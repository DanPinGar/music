import createClient, { type Middleware } from "openapi-fetch";
import type { components, paths } from "./schema";

export type { components, paths };

export type Video = components["schemas"]["VideoDto"];
export type ImportVideoRequest = components["schemas"]["ImportVideoRequest"];
export type SheetMusicRequest = components["schemas"]["SheetMusicRequest"];
export type SystemInfo = components["schemas"]["SystemInfo"];
export type Problem = components["schemas"]["Problem"];
export type Thumbnails = components["schemas"]["ThumbnailsDto"];
export type Preparation = components["schemas"]["PreparationDto"];
export type Peaks = components["schemas"]["PeaksDto"];
export type Attacks = components["schemas"]["AttacksDto"];
export type VideoState = components["schemas"]["VideoStateDto"];
export type Marker = components["schemas"]["MarkerDto"];
export type NewMarker = components["schemas"]["NewMarkerDto"];
export type MarkerChanges = components["schemas"]["MarkerChangesDto"];
export type Comment = components["schemas"]["CommentDto"];
export type CommentFields = components["schemas"]["CommentFieldsDto"];
export type Tool = components["schemas"]["ToolDto"];
export type ToolName = components["schemas"]["ToolNameDto"];
export type Tools = components["schemas"]["ToolsDto"];
export type Engine = components["schemas"]["EngineDto"];
export type InstallStep = components["schemas"]["InstallStepDto"];
export type Job = components["schemas"]["JobDto"];
export type JobStatus = components["schemas"]["JobStatusDto"];
export type JobErrorCode = components["schemas"]["JobErrorCodeDto"];
export type Notes = components["schemas"]["NotesDto"];
export type Note = components["schemas"]["NoteDto"];
export type NoteRevision = components["schemas"]["RevisionDto"];
export type SaveNotesRequest = components["schemas"]["SaveNotesRequest"];
export type Hand = components["schemas"]["HandDto"];
export type Analysis = components["schemas"]["AnalysisDto"];
export type SuggestedSection = components["schemas"]["SuggestedSectionDto"];
export type Pedal = components["schemas"]["PedalDto"];
export type MidiInputEvent = components["schemas"]["MidiInputEvent"];
export type Harmony = components["schemas"]["HarmonyDto"];
export type HarmonySection = components["schemas"]["HarmonySectionDto"];
export type HarmonyChord = components["schemas"]["HarmonyChordDto"];
export type HarmonicFunction = components["schemas"]["HarmonicFunctionDto"];
export type Cadence = components["schemas"]["CadenceDto"];
export type CadenceKind = components["schemas"]["CadenceKindDto"];
export type Modulation = components["schemas"]["ModulationDto"];
export type ModulationKind = components["schemas"]["ModulationKindDto"];
export type NonChordTone = components["schemas"]["NonChordToneDto"];
export type NonChordToneKind = components["schemas"]["NonChordToneKindDto"];
export type VoiceLeading = components["schemas"]["VoiceLeadingDto"];
export type VoiceLeadingKind = components["schemas"]["VoiceLeadingKindDto"];

/** Files of a video that elements load by URL: `<video src>`, CSS backgrounds, frames… */
export type VideoAsset = "media" | "thumbnails" | "peaks" | "sheet-music";

/**
 * Address of a video's file for elements that cannot send headers: the token travels as a
 * query parameter (the API accepts both).
 */
export function assetUrl(
  { baseUrl, token }: ApiClientOptions,
  videoId: string,
  asset: VideoAsset,
): string {
  return `${baseUrl}/videos/${encodeURIComponent(videoId)}/${asset}?token=${encodeURIComponent(token)}`;
}

/** Address of a video's media for `<video src>` (the seek proxy once it exists). */
export function mediaUrl(options: ApiClientOptions, videoId: string): string {
  return assetUrl(options, videoId, "media");
}

/** Address of a video's sheet music (a PDF) for a frame; it changes whenever the video does, so
 * a replaced score is never shown from the cache. */
export function sheetMusicUrl(
  options: ApiClientOptions,
  video: { readonly id: string; readonly updated_at: string },
): string {
  return `${assetUrl(options, video.id, "sheet-music")}&v=${encodeURIComponent(video.updated_at)}`;
}

/** Address of a video's notes as a MIDI file, to download with a link (the newest revision,
 * or the one numbered `revision`). */
export function notesMidiUrl(
  { baseUrl, token }: ApiClientOptions,
  videoId: string,
  revision?: number,
): string {
  const number = revision === undefined ? "" : `&revision=${revision}`;
  return `${baseUrl}/videos/${encodeURIComponent(videoId)}/notes/midi?token=${encodeURIComponent(token)}${number}`;
}

/** Address of the WebSocket relaying the computer's MIDI inputs, one `MidiInputEvent` per
 * message. */
export function midiInputUrl({ baseUrl, token }: ApiClientOptions): string {
  return `${baseUrl.replace(/^http/, "ws")}/midi/input?token=${encodeURIComponent(token)}`;
}

export interface ApiClientOptions {
  /** Address of the core API, e.g. http://127.0.0.1:52817 */
  readonly baseUrl: string;
  /** Session token sent as `Authorization: Bearer <token>`. */
  readonly token: string;
}

/** Typed client of the Segno core API; paths and payloads come from its OpenAPI document. */
export function createApiClient({ baseUrl, token }: ApiClientOptions) {
  const client = createClient<paths>({ baseUrl });
  const auth: Middleware = {
    onRequest({ request }) {
      request.headers.set("Authorization", `Bearer ${token}`);
      return request;
    },
  };
  client.use(auth);
  return client;
}

export type ApiClient = ReturnType<typeof createApiClient>;

/** A request that the API answered with an error status. */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly problem: Problem | undefined;

  constructor(status: number, problem: Problem | undefined) {
    super(problem?.detail ?? problem?.title ?? `Request failed with status ${status}`);
    this.name = "ApiRequestError";
    this.status = status;
    this.problem = problem;
  }
}

/** The response data, or an {@link ApiRequestError} carrying the problem details. */
export function expectData<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.error === undefined && result.data !== undefined) return result.data;
  throw new ApiRequestError(result.response.status, asProblem(result.error));
}

function asProblem(error: unknown): Problem | undefined {
  if (typeof error === "object" && error !== null && "status" in error && "title" in error) {
    return error as Problem;
  }
  return undefined;
}
