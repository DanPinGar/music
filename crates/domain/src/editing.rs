//! Correcting the notes: the note editor saves the user's notes as a new revision, in
//! `notes/v2`, keeping every earlier one.

use crate::{
    Artifact, ArtifactKind, ArtifactRepository, Author, DomainError, MediaStore, Note,
    NoteRevision, NoteRevisionRepository, NoteSet, Result, RevisionParent, VideoId,
    VideoRepository,
};

/// What saving the user's notes needs.
#[derive(Clone, Copy)]
pub struct EditContext<'a> {
    pub videos: &'a dyn VideoRepository,
    pub artifacts: &'a dyn ArtifactRepository,
    pub revisions: &'a dyn NoteRevisionRepository,
    pub store: &'a dyn MediaStore,
}

/// The file of a saved revision, in its artifact folder.
const NOTES_FILE: &str = "notes.json";

/// Saves the user's notes as the newest revision of a video's notes and returns it.
///
/// `parent` is the number of the revision the notes were edited from (`None` for notes made
/// from nothing), which must still be the newest: when a transcription or another save made a
/// newer one meanwhile, this fails with [`DomainError::Conflict`], and saving again on top of
/// the newest is the caller's choice. Notes that make no sense fail with
/// [`DomainError::Invalid`]. The revision keeps the keyboard of the one before.
pub async fn save_notes(
    context: EditContext<'_>,
    video: VideoId,
    parent: Option<u32>,
    notes: Vec<Note>,
) -> Result<(NoteRevision, NoteSet)> {
    let video = context.videos.get(video).await?;
    let latest = context.revisions.latest_revision(video.id).await?;
    let newest = latest.as_ref().map(|revision| revision.number);
    if parent != newest {
        return Err(DomainError::Conflict(match newest {
            Some(newest) => {
                format!("the notes have changed since they were opened: revision {newest} is newer")
            }
            None => "the video has no notes to edit".into(),
        }));
    }
    let set = NoteSet::edited(notes).validated()?;
    let bytes = serde_json::to_vec(&set).map_err(DomainError::storage)?;

    let mut artifact = Artifact::new(
        video.id,
        ArtifactKind::Notes,
        NoteSet::V2,
        Artifact::USER,
        None,
        String::new(),
    );
    // A folder of its own: two saves racing each other never write into the same one.
    let folder = artifact.id.to_string();
    artifact.path = context
        .store
        .write_artifact(video.id, &folder, NOTES_FILE, &bytes)
        .await?;
    let saved = context
        .revisions
        .commit_revision(
            video.id,
            std::slice::from_ref(&artifact),
            Author::User,
            artifact.id,
            None,
            RevisionParent::Expected(parent),
        )
        .await;
    match saved {
        Ok(revision) => Ok((revision, set)),
        Err(err) => {
            let _ = context.store.remove_artifact_dir(video.id, &folder).await;
            Err(err)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fakes::{Artifacts, Revisions, Store, Videos};
    use crate::{ArtifactId, Hand, NoteSource, Video, VideoSource};

    struct World {
        videos: Videos,
        artifacts: Artifacts,
        revisions: Revisions,
        store: Store,
        video: Video,
    }

    impl World {
        fn new() -> Self {
            let video = Video::new_importing(VideoSource::File, "Passwonky", None).unwrap();
            let videos = Videos::default();
            videos.saved.lock().unwrap().push(video.clone());
            let artifacts = Artifacts::default();
            let revisions = Revisions::sharing(&artifacts);
            Self {
                videos,
                artifacts,
                revisions,
                store: Store::default(),
                video,
            }
        }

        fn context(&self) -> EditContext<'_> {
            EditContext {
                videos: &self.videos,
                artifacts: &self.artifacts,
                revisions: &self.revisions,
                store: &self.store,
            }
        }

        /// A transcription's revision, with its keyboard.
        async fn transcribed(&self) -> NoteRevision {
            let latest = self.revisions.latest_revision(self.video.id).await.unwrap();
            let revision = NoteRevision::after(
                latest.as_ref(),
                self.video.id,
                Author::Auto,
                ArtifactId::new(),
                Some(ArtifactId::new()),
            );
            self.revisions.insert_revision(&revision).await.unwrap();
            revision
        }
    }

    fn note(id: &str, pitch: u8, onset: f64) -> Note {
        Note {
            id: id.into(),
            pitch,
            onset,
            offset: onset + 0.5,
            velocity: Some(80),
            hand: Some(Hand::Left),
            track: None,
            confidence: 1.0,
            sources: vec![NoteSource::Vision, NoteSource::User],
        }
    }

    #[tokio::test]
    async fn the_users_notes_become_the_next_revision() {
        let world = World::new();
        let first = world.transcribed().await;

        let (saved, returned_set) = save_notes(
            world.context(),
            world.video.id,
            Some(1),
            vec![note("n_0002", 64, 1.0), note("n_0001", 60, 0.5)],
        )
        .await
        .unwrap();

        assert_eq!(
            (saved.number, saved.parent, saved.author),
            (2, Some(first.id), Author::User)
        );
        assert_eq!(saved.keyboard, first.keyboard);
        let artifact = world.artifacts.get_artifact(saved.notes).await.unwrap();
        assert_eq!(
            (artifact.schema.as_str(), artifact.producer.as_str()),
            ("notes/v2", "user")
        );
        assert_eq!(
            artifact.path,
            format!("artifacts/{}/{}/notes.json", world.video.id, artifact.id)
        );
        let written = world.store.written.lock().unwrap();
        let set: NoteSet = serde_json::from_slice(&written[0].1).unwrap();
        assert_eq!(returned_set, set);
        assert_eq!(set.schema, "notes/v2");
        let ids: Vec<&str> = set.notes.iter().map(|note| note.id.as_str()).collect();
        assert_eq!(ids, ["n_0001", "n_0002"], "in order");
    }

    #[tokio::test]
    async fn saving_over_a_newer_revision_is_a_conflict() {
        let world = World::new();
        world.transcribed().await;
        world.transcribed().await;

        let stale = save_notes(world.context(), world.video.id, Some(1), vec![]).await;
        assert!(matches!(stale, Err(DomainError::Conflict(_))));
        let on_top = save_notes(world.context(), world.video.id, Some(2), vec![]).await;
        assert_eq!(on_top.unwrap().0.number, 3);
    }

    #[tokio::test]
    async fn nonsense_is_not_saved() {
        let world = World::new();
        world.transcribed().await;
        let twice = vec![note("n_0001", 60, 0.5), note("n_0001", 62, 0.5)];
        let saved = save_notes(world.context(), world.video.id, Some(1), twice).await;
        assert!(matches!(saved, Err(DomainError::Invalid(_))));
        assert!(world.store.written.lock().unwrap().is_empty());
        assert_eq!(
            world
                .revisions
                .revisions_of(world.video.id)
                .await
                .unwrap()
                .len(),
            1
        );
    }

    #[tokio::test]
    async fn notes_can_start_from_nothing() {
        let world = World::new();
        let (saved, _) = save_notes(
            world.context(),
            world.video.id,
            None,
            vec![note("n_0001", 60, 0.0)],
        )
        .await
        .unwrap();
        assert_eq!(
            (saved.number, saved.parent, saved.keyboard),
            (1, None, None)
        );
        let missing = save_notes(world.context(), VideoId::new(), None, vec![]).await;
        assert!(matches!(missing, Err(DomainError::NotFound { .. })));
    }
}
