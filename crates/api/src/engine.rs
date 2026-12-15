//! The analysis engine: whether it is there, and installing it when the user asks for it. The
//! desktop app ships the engine as a bundle and installs it with uv on demand (see
//! `segno_jobs::EngineInstall`); once installed, transcription starts.

use std::pin::Pin;
use std::sync::{Arc, Mutex, PoisonError};

use async_trait::async_trait;
use segno_jobs::{EngineProgram, InstallStage};
use tokio::sync::watch;

use crate::wait_shutdown;

/// A step of installing the engine.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallStep {
    /// Getting uv, the installer.
    Tools,
    Python,
    Packages,
    Checking,
    /// Downloading the audio model.
    Model,
}

impl From<InstallStage> for InstallStep {
    fn from(stage: InstallStage) -> Self {
        match stage {
            InstallStage::Python => Self::Python,
            InstallStage::Packages => Self::Packages,
            InstallStage::Checking => Self::Checking,
            InstallStage::Model => Self::Model,
        }
    }
}

/// Where the engine stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EngineState {
    /// Found and working: transcription is available.
    Ready,
    /// Not installed, and it can be.
    Missing,
    Installing(InstallStep),
    /// The last install failed (`EngineStatus::error` says why); it can be tried again.
    Failed,
    /// Not installed, and nothing to install it with (a core without the bundle).
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EngineStatus {
    pub state: EngineState,
    /// The version in use.
    pub version: Option<String>,
    pub error: Option<String>,
}

/// Port: installs the engine, reporting each step, and returns it ready to run.
#[async_trait]
pub trait EngineInstaller: Send + Sync {
    async fn install(
        &self,
        step: &(dyn Fn(InstallStep) + Send + Sync),
    ) -> Result<EngineProgram, String>;
}

type OnInstalled =
    Box<dyn Fn(EngineProgram) -> Pin<Box<dyn Future<Output = ()> + Send>> + Send + Sync>;

struct FinishGuard(watch::Sender<bool>);

impl Drop for FinishGuard {
    fn drop(&mut self) {
        let _ = self.0.send(true);
    }
}

/// The engine's state, and its install when there is one to run.
pub struct Engine {
    status: Mutex<EngineStatus>,
    installer: Option<Arc<dyn EngineInstaller>>,
    /// Awaited with the engine just installed, so what needs it starts before it shows ready.
    on_installed: OnInstalled,
    shutdown: Option<watch::Receiver<bool>>,
    installing_done: Mutex<Option<watch::Receiver<bool>>>,
}

impl Engine {
    /// The engine as found at start-up (`None`: not found), and how to install it if missing.
    pub fn new<F>(
        found: Option<&EngineProgram>,
        installer: Option<Arc<dyn EngineInstaller>>,
        on_installed: impl Fn(EngineProgram) -> F + Send + Sync + 'static,
    ) -> Arc<Self>
    where
        F: Future<Output = ()> + Send + 'static,
    {
        Self::create(found, installer, None, on_installed)
    }

    /// Like [`Engine::new`], cancelling any in-flight installation when `shutdown` fires.
    pub fn with_shutdown<F>(
        found: Option<&EngineProgram>,
        installer: Option<Arc<dyn EngineInstaller>>,
        shutdown: watch::Receiver<bool>,
        on_installed: impl Fn(EngineProgram) -> F + Send + Sync + 'static,
    ) -> Arc<Self>
    where
        F: Future<Output = ()> + Send + 'static,
    {
        Self::create(found, installer, Some(shutdown), on_installed)
    }

    fn create<F>(
        found: Option<&EngineProgram>,
        installer: Option<Arc<dyn EngineInstaller>>,
        shutdown: Option<watch::Receiver<bool>>,
        on_installed: impl Fn(EngineProgram) -> F + Send + Sync + 'static,
    ) -> Arc<Self>
    where
        F: Future<Output = ()> + Send + 'static,
    {
        let state = match (found, &installer) {
            (Some(_), _) => EngineState::Ready,
            (None, Some(_)) => EngineState::Missing,
            (None, None) => EngineState::Unavailable,
        };
        Arc::new(Self {
            status: Mutex::new(EngineStatus {
                state,
                version: found.map(|engine| engine.version.clone()),
                error: None,
            }),
            installer,
            on_installed: Box::new(move |engine| Box::pin(on_installed(engine))),
            shutdown,
            installing_done: Mutex::new(None),
        })
    }

    /// An engine that is not there and cannot be installed.
    pub fn unavailable() -> Arc<Self> {
        Self::new(None, None, |_| async {})
    }

    pub fn status(&self) -> EngineStatus {
        self.lock().clone()
    }

    /// Starts installing the engine in the background, unless it is ready, being installed or
    /// cannot be; returns where it stands then.
    pub fn install(self: &Arc<Self>) -> EngineStatus {
        let Some(installer) = self.installer.clone() else {
            return self.status();
        };
        {
            let mut status = self.lock();
            match status.state {
                EngineState::Missing | EngineState::Failed => {
                    status.state = EngineState::Installing(InstallStep::Tools);
                    status.error = None;
                }
                _ => return status.clone(),
            }
        }
        let (done_tx, done_rx) = watch::channel(false);
        *self
            .installing_done
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = Some(done_rx);
        let engine = self.clone();
        let mut shutdown = self.shutdown.clone();
        tokio::spawn(async move {
            let _done = FinishGuard(done_tx);
            let step = |step| engine.lock().state = EngineState::Installing(step);
            tracing::info!("installing the analysis engine");
            let shutdown_fut = async {
                match &mut shutdown {
                    Some(rx) => wait_shutdown(rx).await,
                    None => std::future::pending().await,
                }
            };
            tokio::select! {
                result = installer.install(&step) => match result {
                    Ok(program) => {
                        tracing::info!(version = %program.version, "analysis engine installed");
                        let version = program.version.clone();
                        (engine.on_installed)(program).await;
                        *engine.lock() = EngineStatus {
                            state: EngineState::Ready,
                            version: Some(version),
                            error: None,
                        };
                    }
                    Err(error) => {
                        tracing::warn!(%error, "the analysis engine could not be installed");
                        let mut status = engine.lock();
                        status.state = EngineState::Failed;
                        status.error = Some(error);
                    }
                },
                _ = shutdown_fut => {
                    tracing::info!("analysis engine installation interrupted by shutdown");
                }
            }
        });
        self.status()
    }

    /// Waits for any in-flight engine installation task to exit after shutdown is signalled.
    pub async fn wait_stopped(&self) {
        let maybe_rx = self
            .installing_done
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        if let Some(mut rx) = maybe_rx {
            let _ = rx.wait_for(|&done| done).await;
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, EngineStatus> {
        self.status.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::time::Duration;

    use super::*;

    struct Installer(Result<(), String>);

    #[async_trait]
    impl EngineInstaller for Installer {
        async fn install(
            &self,
            step: &(dyn Fn(InstallStep) + Send + Sync),
        ) -> Result<EngineProgram, String> {
            step(InstallStep::Packages);
            tokio::time::sleep(Duration::from_millis(20)).await;
            self.0.clone().map(|()| EngineProgram {
                program: PathBuf::from("segno-engine"),
                version: "0.1.0".into(),
            })
        }
    }

    async fn settled(engine: &Engine) -> EngineStatus {
        for _ in 0..100 {
            let status = engine.status();
            if !matches!(status.state, EngineState::Installing(_)) {
                return status;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("still installing");
    }

    #[tokio::test]
    async fn installs_once_and_starts_what_needs_it() {
        let installed = Arc::new(Mutex::new(Vec::new()));
        let seen = installed.clone();
        let engine = Engine::new(None, Some(Arc::new(Installer(Ok(())))), move |program| {
            seen.lock().unwrap().push(program.version);
            async {}
        });
        assert_eq!(engine.status().state, EngineState::Missing);
        assert!(matches!(engine.install().state, EngineState::Installing(_)));
        // Asked again while installing: nothing new.
        assert!(matches!(engine.install().state, EngineState::Installing(_)));
        let status = settled(&engine).await;
        assert_eq!(status.state, EngineState::Ready);
        assert_eq!(status.version.as_deref(), Some("0.1.0"));
        assert_eq!(*installed.lock().unwrap(), ["0.1.0"]);
        assert_eq!(engine.install().state, EngineState::Ready);
    }

    #[tokio::test]
    async fn a_failed_install_says_why_and_can_be_tried_again() {
        let engine = Engine::new(
            None,
            Some(Arc::new(Installer(Err("no network".into())))),
            |_| async {},
        );
        engine.install();
        let status = settled(&engine).await;
        assert_eq!(
            (status.state, status.error.as_deref()),
            (EngineState::Failed, Some("no network"))
        );
        assert!(matches!(engine.install().state, EngineState::Installing(_)));
        assert_eq!(
            Engine::unavailable().install().state,
            EngineState::Unavailable
        );
    }
}
