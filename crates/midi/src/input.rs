//! Live MIDI input: the messages of the computer's MIDI keyboards, pedals and controllers, for
//! MIDI learn (and, later, practice).
//!
//! The core listens rather than the webview because WebKit, the webview on macOS, has no Web
//! MIDI. Inputs are opened only while someone listens: on Windows a MIDI input may be open in
//! one program at a time, so Segno holds none while it has no use for them.

use std::any::Any;
use std::cell::RefCell;
use std::collections::{BTreeMap, HashSet};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, PoisonError, Weak};
use std::time::Duration;

use tokio::sync::broadcast;

/// How often the inputs are looked for again: MIDI systems do not all say when one is plugged
/// in.
const SCAN_EVERY: Duration = Duration::from_secs(1);
/// Messages kept for a listener that falls behind; older ones are skipped.
const BACKLOG: usize = 256;

/// What a listener hears.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MidiEvent {
    /// The inputs open now, by name: when listening starts and whenever one comes or goes.
    Inputs(Vec<String>),
    /// A message from an input, status byte first.
    Message { input: String, data: Vec<u8> },
}

/// Hands an input's messages on, from the MIDI system's thread.
pub type Deliver = Box<dyn FnMut(&[u8]) + Send>;

/// An input the system offers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Port {
    /// Stable while the device stays plugged in.
    pub id: String,
    pub name: String,
}

/// Where MIDI input comes from: the computer's MIDI system ([`SystemPorts`]) or a test's.
pub trait MidiPorts: Send + Sync + 'static {
    /// The inputs there are now.
    fn ports(&self) -> Vec<Port>;
    /// Opens an input: it hands each message to `deliver` until the connection returned is
    /// dropped.
    fn open(&self, port: &Port, deliver: Deliver) -> Result<Box<dyn Any>, String>;
}

/// The computer's MIDI inputs, through midir (WinMM on Windows, CoreMIDI on macOS, ALSA on
/// Linux). System messages (clock, active sensing, SysEx) are left out.
pub struct SystemPorts;

const CLIENT: &str = "Segno";

thread_local! {
    /// One enumeration client reused on the scanner thread (dropped when the thread exits).
    static ENUMERATOR: RefCell<Option<midir::MidiInput>> = const { RefCell::new(None) };
}

impl MidiPorts for SystemPorts {
    fn ports(&self) -> Vec<Port> {
        ENUMERATOR.with(|slot| {
            let mut slot = slot.borrow_mut();
            let input = match slot.as_mut() {
                Some(input) => input,
                None => {
                    let Ok(created) = midir::MidiInput::new(CLIENT) else {
                        return Vec::new();
                    };
                    slot.insert(created)
                }
            };
            input
                .ports()
                .iter()
                .filter_map(|port| {
                    let name = input.port_name(port).ok()?;
                    Some(Port {
                        id: port.id(),
                        name,
                    })
                })
                .collect()
        })
    }

    fn open(&self, port: &Port, mut deliver: Deliver) -> Result<Box<dyn Any>, String> {
        let mut input = midir::MidiInput::new(CLIENT).map_err(|err| err.to_string())?;
        input.ignore(midir::Ignore::All);
        let found = input
            .find_port_by_id(&port.id)
            .filter(|found| input.port_name(found).ok().as_deref() == Some(port.name.as_str()))
            .ok_or_else(|| "unplugged".to_owned())?;
        let connection = input
            .connect(&found, CLIENT, move |_, data, _| deliver(data), ())
            .map_err(|err| err.to_string())?;
        Ok(Box::new(connection))
    }
}

/// Every MIDI input, shared by whoever listens: they are open while someone does.
pub struct MidiInputs {
    ports: Arc<dyn MidiPorts>,
    scan_every: Duration,
    listening: Mutex<Weak<Listening>>,
    /// Serialises scanner teardown and startup so WinMM handles finish closing before a quick
    /// reconnect tries to reopen the same device (`MMSYSERR_ALLOCATED`).
    session: Arc<Mutex<()>>,
}

impl MidiInputs {
    pub fn new(ports: Arc<dyn MidiPorts>) -> Self {
        Self::scanning_every(ports, SCAN_EVERY)
    }

    /// The computer's MIDI inputs.
    pub fn system() -> Self {
        Self::new(Arc::new(SystemPorts))
    }

    pub fn scanning_every(ports: Arc<dyn MidiPorts>, every: Duration) -> Self {
        Self {
            ports,
            scan_every: every,
            listening: Mutex::new(Weak::new()),
            session: Arc::new(Mutex::new(())),
        }
    }

    /// Listens to every input, and to those plugged in later, until the listener is dropped
    /// (the inputs close with the last one). It first hears the inputs open now.
    pub fn listen(&self) -> Listener {
        let mut current = self
            .listening
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let listening = current.upgrade().unwrap_or_else(|| {
            let started = Arc::new(Listening::start(
                self.ports.clone(),
                self.scan_every,
                self.session.clone(),
            ));
            *current = Arc::downgrade(&started);
            started
        });
        // Subscribed before reading the inputs, so a change in between is not missed.
        let events = listening.events.subscribe();
        let first = listening.inputs();
        Listener {
            _listening: listening,
            events,
            first: Some(first),
            inputs: None,
        }
    }
}

/// One listener's messages.
pub struct Listener {
    _listening: Arc<Listening>,
    events: broadcast::Receiver<MidiEvent>,
    first: Option<Vec<String>>,
    /// The inputs last told, not to tell them twice.
    inputs: Option<Vec<String>>,
}

impl Listener {
    /// The next event; messages missed by falling behind are skipped.
    pub async fn next(&mut self) -> MidiEvent {
        if let Some(first) = self.first.take() {
            self.inputs = Some(first.clone());
            return MidiEvent::Inputs(first);
        }
        loop {
            match self.events.recv().await {
                Ok(MidiEvent::Inputs(names)) => {
                    if self.inputs.as_ref() != Some(&names) {
                        self.inputs = Some(names.clone());
                        return MidiEvent::Inputs(names);
                    }
                }
                Ok(event) => return event,
                Err(broadcast::error::RecvError::Lagged(skipped)) => {
                    tracing::warn!(skipped, "a MIDI listener fell behind");
                    let current = self._listening.inputs();
                    self.inputs = Some(current.clone());
                    return MidiEvent::Inputs(current);
                }
                // The sender lives as long as the listener's `Listening`.
                Err(broadcast::error::RecvError::Closed) => std::future::pending().await,
            }
        }
    }
}

/// The inputs open for the listeners, scanned for on a thread of their own.
struct Listening {
    events: broadcast::Sender<MidiEvent>,
    inputs: Arc<Mutex<Vec<String>>>,
    /// Dropped with the last listener, which stops the scanning and closes the inputs.
    _stop: mpsc::Sender<()>,
}

impl Listening {
    fn start(ports: Arc<dyn MidiPorts>, every: Duration, session: Arc<Mutex<()>>) -> Self {
        let (events, _) = broadcast::channel(BACKLOG);
        let inputs = Arc::new(Mutex::new(Vec::new()));
        let (stop, stopped) = mpsc::channel();
        let scanner = Scanner {
            ports,
            events: events.clone(),
            inputs: inputs.clone(),
            session,
        };
        if let Err(err) = std::thread::Builder::new()
            .name("midi-input".into())
            .spawn(move || scanner.run(&stopped, every))
        {
            tracing::error!(error = %err, "could not start the MIDI input thread");
        }
        Self {
            events,
            inputs,
            _stop: stop,
        }
    }

    fn inputs(&self) -> Vec<String> {
        self.inputs
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }
}

struct Scanner {
    ports: Arc<dyn MidiPorts>,
    events: broadcast::Sender<MidiEvent>,
    inputs: Arc<Mutex<Vec<String>>>,
    session: Arc<Mutex<()>>,
}

impl Scanner {
    fn run(&self, stopped: &mpsc::Receiver<()>, every: Duration) {
        // Hold the session lock across the entire lifetime of `open` so a reconnecting listener's
        // scanner cannot open devices until this scanner has dropped all of its open handles.
        let _session = self.session.lock().unwrap_or_else(PoisonError::into_inner);
        // By id: the connection (dropping it closes the input) and the name.
        let mut open: BTreeMap<String, (Box<dyn Any>, String)> = BTreeMap::new();
        // Inputs that would not open (another program has them), told once per (id, name).
        let mut refused: HashSet<(String, String)> = HashSet::new();
        loop {
            let ports = self.ports.ports();
            let before = open.len();
            open.retain(|id, (_, name)| {
                ports
                    .iter()
                    .any(|port| &port.id == id && &port.name == name)
            });
            let mut changed = open.len() != before;
            refused.retain(|(id, name)| {
                ports
                    .iter()
                    .any(|port| &port.id == id && &port.name == name)
            });
            for port in &ports {
                if open
                    .get(&port.id)
                    .is_some_and(|(_, name)| name == &port.name)
                {
                    continue;
                }
                match self.ports.open(port, self.deliver(&port.name)) {
                    Ok(connection) => {
                        tracing::info!(input = %port.name, "listening to a MIDI input");
                        refused.remove(&(port.id.clone(), port.name.clone()));
                        open.insert(port.id.clone(), (connection, port.name.clone()));
                        changed = true;
                    }
                    Err(err) => {
                        if refused.insert((port.id.clone(), port.name.clone())) {
                            tracing::warn!(input = %port.name, error = %err, "a MIDI input would not open");
                        }
                    }
                }
            }
            if changed {
                let mut names: Vec<String> = open.values().map(|(_, name)| name.clone()).collect();
                names.sort();
                *self.inputs.lock().unwrap_or_else(PoisonError::into_inner) = names.clone();
                // No listener left is fine: the thread is about to stop.
                let _ = self.events.send(MidiEvent::Inputs(names));
            }
            match stopped.recv_timeout(every) {
                Err(RecvTimeoutError::Timeout) => {}
                Ok(()) | Err(RecvTimeoutError::Disconnected) => break,
            }
        }
        // Close every open MIDI handle before releasing `_session`.
        drop(open);
    }

    fn deliver(&self, input: &str) -> Deliver {
        let events = self.events.clone();
        let input = input.to_owned();
        Box::new(move |data| {
            let _ = events.send(MidiEvent::Message {
                input: input.clone(),
                data: data.to_vec(),
            });
        })
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use super::*;

    /// Inputs a test plugs in, plays and unplugs.
    #[derive(Default)]
    struct FakePorts {
        ports: Mutex<Vec<Port>>,
        open: Arc<Mutex<BTreeMap<String, Deliver>>>,
        refuse: Mutex<HashSet<String>>,
        attempts: AtomicUsize,
    }

    /// Closes its input when dropped, as midir's connections do.
    struct Connection {
        id: String,
        open: Arc<Mutex<BTreeMap<String, Deliver>>>,
    }

    impl Drop for Connection {
        fn drop(&mut self) {
            self.open.lock().unwrap().remove(&self.id);
        }
    }

    impl FakePorts {
        fn plug(&self, id: &str, name: &str) {
            self.ports.lock().unwrap().push(Port {
                id: id.into(),
                name: name.into(),
            });
        }

        fn unplug(&self, id: &str) {
            self.ports.lock().unwrap().retain(|port| port.id != id);
        }

        fn play(&self, id: &str, data: &[u8]) {
            if let Some(deliver) = self.open.lock().unwrap().get_mut(id) {
                deliver(data);
            }
        }

        fn open_count(&self) -> usize {
            self.open.lock().unwrap().len()
        }
    }

    impl MidiPorts for FakePorts {
        fn ports(&self) -> Vec<Port> {
            self.ports.lock().unwrap().clone()
        }

        fn open(&self, port: &Port, deliver: Deliver) -> Result<Box<dyn Any>, String> {
            self.attempts.fetch_add(1, Ordering::SeqCst);
            if self.refuse.lock().unwrap().contains(&port.id) {
                return Err("in use".into());
            }
            self.open.lock().unwrap().insert(port.id.clone(), deliver);
            Ok(Box::new(Connection {
                id: port.id.clone(),
                open: self.open.clone(),
            }))
        }
    }

    const EVERY: Duration = Duration::from_millis(10);

    async fn until(mut done: impl FnMut() -> bool) {
        for _ in 0..500 {
            if done() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        panic!("timed out");
    }

    async fn next(listener: &mut Listener) -> MidiEvent {
        tokio::time::timeout(Duration::from_secs(5), listener.next())
            .await
            .expect("an event")
    }

    /// Waits for the listener to hear that `names` are open (it may first hear fewer, from
    /// before the inputs were scanned).
    async fn hears_inputs(listener: &mut Listener, names: &[&str]) {
        loop {
            match next(listener).await {
                MidiEvent::Inputs(open) if open == names => return,
                MidiEvent::Inputs(_) => {}
                message => panic!("unexpected {message:?}"),
            }
        }
    }

    #[tokio::test]
    async fn listeners_hear_every_input_and_those_plugged_in_later() {
        let ports = Arc::new(FakePorts::default());
        ports.plug("1", "Piano");
        let inputs = MidiInputs::scanning_every(ports.clone(), EVERY);
        let mut listener = inputs.listen();
        hears_inputs(&mut listener, &["Piano"]).await;

        ports.play("1", &[0x90, 21, 100]);
        assert_eq!(
            next(&mut listener).await,
            MidiEvent::Message {
                input: "Piano".into(),
                data: vec![0x90, 21, 100]
            }
        );

        ports.plug("2", "Pedals");
        assert_eq!(
            next(&mut listener).await,
            MidiEvent::Inputs(vec!["Pedals".into(), "Piano".into()])
        );
        ports.unplug("1");
        assert_eq!(
            next(&mut listener).await,
            MidiEvent::Inputs(vec!["Pedals".into()])
        );
        assert_eq!(ports.open_count(), 1);
    }

    #[tokio::test]
    async fn the_inputs_are_open_only_while_someone_listens() {
        let ports = Arc::new(FakePorts::default());
        ports.plug("1", "Piano");
        let inputs = MidiInputs::scanning_every(ports.clone(), EVERY);
        let first = inputs.listen();
        until(|| ports.open_count() == 1).await;

        // A second listener shares the open inputs.
        let mut second = inputs.listen();
        hears_inputs(&mut second, &["Piano"]).await;
        assert_eq!(ports.attempts.load(Ordering::SeqCst), 1);

        drop(first);
        ports.play("1", &[0xB0, 64, 127]);
        assert!(matches!(next(&mut second).await, MidiEvent::Message { .. }));
        drop(second);
        until(|| ports.open_count() == 0).await;

        let _again = inputs.listen();
        until(|| ports.open_count() == 1).await;
    }

    #[tokio::test]
    async fn an_input_that_will_not_open_is_tried_again() {
        let ports = Arc::new(FakePorts::default());
        ports.plug("1", "Piano");
        ports.refuse.lock().unwrap().insert("1".into());
        let inputs = MidiInputs::scanning_every(ports.clone(), EVERY);
        let mut listener = inputs.listen();
        assert_eq!(next(&mut listener).await, MidiEvent::Inputs(vec![]));
        until(|| ports.attempts.load(Ordering::SeqCst) >= 2).await;

        // The program holding it lets it go.
        ports.refuse.lock().unwrap().clear();
        assert_eq!(
            next(&mut listener).await,
            MidiEvent::Inputs(vec!["Piano".into()])
        );
    }

    #[tokio::test]
    async fn reusing_a_port_id_for_a_different_device_reopens_it() {
        let ports = Arc::new(FakePorts::default());
        ports.plug("0", "Piano");
        let inputs = MidiInputs::scanning_every(ports.clone(), EVERY);
        let mut listener = inputs.listen();
        hears_inputs(&mut listener, &["Piano"]).await;

        // WinMM reuses numeric port indices when devices change.
        ports.unplug("0");
        ports.plug("0", "Synth");
        hears_inputs(&mut listener, &["Synth"]).await;

        ports.play("0", &[0x90, 60, 90]);
        assert_eq!(
            next(&mut listener).await,
            MidiEvent::Message {
                input: "Synth".into(),
                data: vec![0x90, 60, 90],
            }
        );
    }

    #[tokio::test]
    async fn lagged_listener_re_emits_current_inputs() {
        let ports = Arc::new(FakePorts::default());
        ports.plug("1", "Piano");
        let inputs = MidiInputs::scanning_every(ports.clone(), EVERY);
        let mut listener = inputs.listen();
        hears_inputs(&mut listener, &["Piano"]).await;

        // Overflow the broadcast backlog while the listener is not reading.
        for _ in 0..(BACKLOG + 32) {
            ports.play("1", &[0x90, 60, 100]);
        }
        assert_eq!(
            next(&mut listener).await,
            MidiEvent::Inputs(vec!["Piano".into()])
        );
    }
}
