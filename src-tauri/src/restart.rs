#[derive(Default)]
pub struct Restart {
    retried: bool,
}
impl Restart {
    pub fn unexpected(&mut self) -> bool {
        !std::mem::replace(&mut self.retried, true)
    }
}

#[test]
fn only_one_automatic_restart_per_launch() {
    let mut restart = Restart::default();
    assert!(restart.unexpected());
    assert!(!restart.unexpected());
    assert!(!restart.unexpected());
}
