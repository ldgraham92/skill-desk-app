const DAY: u64 = 86_400;
pub fn delay(now: u64, success: Option<u64>, failures: u32) -> u64 {
    if failures > 0 {
        return (300u64 << (failures - 1).min(4)).min(3600);
    }
    match success {
        Some(at) if at <= now => DAY.saturating_sub(now - at),
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sleep_only_until_due() {
        assert_eq!(delay(DAY, Some(3600), 0), 3600);
        assert_eq!(delay(DAY, Some(0), 0), 0);
        assert_eq!(delay(22, Some(23), 0), 0);
        assert_eq!(delay(22, None, 0), 0);
    }
    #[test]
    fn failed_checks_back_off() {
        assert_eq!(delay(DAY, None, 1), 300);
        assert_eq!(delay(DAY, None, 2), 600);
        assert_eq!(delay(DAY, None, 100), 3600);
        assert_eq!(delay(DAY, Some(DAY), 0), DAY);
    }
}
