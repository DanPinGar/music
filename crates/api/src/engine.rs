//! The analysis engine: whether it is there, and installing it when the user asks for it. The
//! desktop app ships the engine as a bundle and installs it with uv on demand (see
//! `segno_jobs::EngineInstall`); once installed, transcription starts.

use std::pin::Pin;
use std::sync::{Arc, Mutex, PoisonError};

use async_trait::async_trait;
use segno_jobs::{EngineProgram, InstallStage};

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

/// The engine's state, and its install when there is one to run.
pub struct Engine {
    status: Mutex<EngineStatus>,
    installer: Option<Arc<dyn EngineInstaller>>,
    /// Awaited with the engine just installed, so what needs it starts before it shows ready.
    on_installed: OnInstalled,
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
        let engine = self.clone();
        tokio::spawn(async move {
            let step = |step| engine.lock().state = EngineState::Installing(step);
            tracing::info!("installing the analysis engine");
            match installer.install(&step).await {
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
            }
        });
        self.status()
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
