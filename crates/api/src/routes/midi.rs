//! The computer's MIDI inputs, relayed to the UI over a WebSocket: MIDI learn binds their keys,
//! pedals and controllers to commands.

use std::sync::Arc;

use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::response::Response;
use segno_midi::{MidiEvent, MidiInputs};
use serde::Serialize;
use tokio::sync::watch;
use utoipa::ToSchema;

use crate::{AppState, Problem, wait_shutdown};

/// What the MIDI input socket sends, one JSON text message each.
#[derive(Debug, Serialize, ToSchema)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum MidiInputEvent {
    /// The inputs open, by name: first, and whenever one is plugged in or unplugged.
    Inputs { names: Vec<String> },
    /// A message from an input, status byte first (system messages are left out).
    Message { input: String, data: Vec<u8> },
}

impl From<MidiEvent> for MidiInputEvent {
    fn from(event: MidiEvent) -> Self {
        match event {
            MidiEvent::Inputs(names) => Self::Inputs { names },
            MidiEvent::Message { input, data } => Self::Message { input, data },
        }
    }
}

/// A WebSocket relaying every message of the computer's MIDI inputs, and those plugged in
/// later. The inputs are open while a socket is: on Windows no other program can use them
/// meanwhile. The token goes in the `token` query parameter (browsers send no headers with
/// a WebSocket).
#[utoipa::path(
    get,
    path = "/midi/input",
    tag = "midi",
    security(("token" = [])),
    responses(
        (status = 101, description = "Switching to the WebSocket, which sends each event as a JSON text message", body = MidiInputEvent),
        (status = 401, description = "Missing or invalid token", body = Problem)
    )
)]
pub async fn midi_input(State(state): State<AppState>, socket: WebSocketUpgrade) -> Response {
    let midi = state.midi.clone();
    let shutdown = state.shutdown_signal();
    socket.on_upgrade(move |socket| relay(socket, midi, shutdown))
}

async fn relay(mut socket: WebSocket, midi: Arc<MidiInputs>, mut shutdown: watch::Receiver<bool>) {
    let mut listener = midi.listen();
    loop {
        tokio::select! {
            _ = wait_shutdown(&mut shutdown) => {
                let _ = socket.send(Message::Close(None)).await;
                return;
            }
            event = listener.next() => {
                let event = MidiInputEvent::from(event);
                let Ok(text) = serde_json::to_string(&event) else { continue };
                if socket.send(Message::Text(text.into())).await.is_err() {
                    return;
                }
            }
            received = socket.recv() => match received {
                // The UI says nothing; it only closes.
                Some(Ok(Message::Close(_)) | Err(_)) | None => return,
                Some(Ok(_)) => {}
            },
        }
    }
}
