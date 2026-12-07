//! Identifiers of the entities: UUIDv7, time-ordered, so they sort by creation and are safe to
//! merge when libraries are synchronised in the future.

/// Declares an identifier type like [`crate::VideoId`]: new, from and to a UUID, text and serde.
macro_rules! entity_id {
    ($(#[$meta:meta])* $name:ident, $entity:literal) => {
        $(#[$meta])*
        #[derive(
            Debug,
            Clone,
            Copy,
            PartialEq,
            Eq,
            Hash,
            PartialOrd,
            Ord,
            serde::Serialize,
            serde::Deserialize,
        )]
        #[serde(transparent)]
        pub struct $name(uuid::Uuid);

        impl $name {
            pub fn new() -> Self {
                Self(uuid::Uuid::now_v7())
            }

            pub fn from_uuid(uuid: uuid::Uuid) -> Self {
                Self(uuid)
            }

            pub fn as_uuid(&self) -> uuid::Uuid {
                self.0
            }
        }

        impl Default for $name {
            fn default() -> Self {
                Self::new()
            }
        }

        impl std::fmt::Display for $name {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                self.0.fmt(f)
            }
        }

        impl std::str::FromStr for $name {
            type Err = crate::DomainError;

            fn from_str(s: &str) -> crate::Result<Self> {
                uuid::Uuid::parse_str(s).map(Self).map_err(|_| {
                    crate::DomainError::Invalid(format!(concat!("invalid ", $entity, " id: {}"), s))
                })
            }
        }
    };
}

pub(crate) use entity_id;
