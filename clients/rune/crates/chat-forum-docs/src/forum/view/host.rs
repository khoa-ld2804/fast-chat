//! Forum UI host abstraction implemented by [`ForumState`].

use crate::forum::state::ForumState;

pub trait ForumHost {
    fn forum(&self) -> &ForumState;
    fn forum_mut(&mut self) -> &mut ForumState;
}

impl ForumHost for ForumState {
    fn forum(&self) -> &ForumState {
        self
    }
    fn forum_mut(&mut self) -> &mut ForumState {
        self
    }
}
