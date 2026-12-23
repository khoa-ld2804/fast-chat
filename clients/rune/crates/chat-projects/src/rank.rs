//! Fractional rank helpers (base-62, ASCII/C collation), mirroring
//! `clients/web/src/core/projects/rank.ts` and docs/13 §5.1.

pub const RANK_DIGITS: &str = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
pub const RANK_MAX_BYTES: usize = 255;
const BASE: usize = 62;
const ZERO: u8 = b'0';

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RankError {
    InvalidLower,
    InvalidUpper,
    OutOfOrder,
    TooLong,
}

fn digit_index(b: u8) -> Option<usize> {
    RANK_DIGITS.as_bytes().iter().position(|c| *c == b)
}

pub fn is_valid_rank(rank: &str) -> bool {
    if rank.is_empty() || rank.len() > RANK_MAX_BYTES {
        return false;
    }
    let bytes = rank.as_bytes();
    if bytes.iter().any(|b| digit_index(*b).is_none()) {
        return false;
    }
    *bytes.last().unwrap() != ZERO
}

fn midpoint(a: &[u8], b: Option<&[u8]>) -> Result<Vec<u8>, RankError> {
    if let Some(b) = b {
        if a >= b {
            return Err(RankError::OutOfOrder);
        }
    }
    if a.last() == Some(&ZERO) || b.and_then(|b| b.last()) == Some(&ZERO) {
        return Err(RankError::InvalidLower);
    }
    if let Some(b) = b {
        let mut n = 0usize;
        while n < a.len().max(b.len()) {
            let ac = a.get(n).copied().unwrap_or(ZERO);
            let bc = b.get(n).copied().unwrap_or(ZERO);
            if ac != bc {
                break;
            }
            n += 1;
        }
        if n > 0 {
            let mut out = b[..n].to_vec();
            let a_tail = if n < a.len() { &a[n..] } else { &[][..] };
            let b_tail = if n < b.len() { Some(&b[n..]) } else { None };
            out.extend(midpoint(a_tail, b_tail)?);
            return Ok(out);
        }
    }
    let digit_a = a.first().and_then(|c| digit_index(*c)).unwrap_or(0);
    let digit_b = match b {
        Some(b) => b.first().and_then(|c| digit_index(*c)).unwrap_or(BASE - 1),
        None => BASE,
    };
    if digit_b > digit_a + 1 {
        let mid = (digit_a + digit_b).div_ceil(2);
        return Ok(vec![RANK_DIGITS.as_bytes()[mid]]);
    }
    if let Some(b) = b {
        if b.len() > 1 {
            return Ok(vec![b[0]]);
        }
    }
    let mut out = vec![RANK_DIGITS.as_bytes()[digit_a]];
    let a_tail = if a.len() > 1 { &a[1..] } else { &[][..] };
    out.extend(midpoint(a_tail, None)?);
    Ok(out)
}

/// Generate a rank strictly between `a` and `b` (`None` = open bound).
pub fn rank_between(a: Option<&str>, b: Option<&str>) -> Result<String, RankError> {
    if let Some(a) = a {
        if !is_valid_rank(a) {
            return Err(RankError::InvalidLower);
        }
    }
    if let Some(b) = b {
        if !is_valid_rank(b) {
            return Err(RankError::InvalidUpper);
        }
    }
    if let (Some(a), Some(b)) = (a, b) {
        if a >= b {
            return Err(RankError::OutOfOrder);
        }
    }
    let result = match (a, b) {
        (None, None) => b"V".to_vec(),
        (None, Some(b)) => midpoint(&[], Some(b.as_bytes()))?,
        (Some(a), None) => midpoint(a.as_bytes(), None)?,
        (Some(a), Some(b)) => midpoint(a.as_bytes(), Some(b.as_bytes()))?,
    };
    if result.len() > RANK_MAX_BYTES {
        return Err(RankError::TooLong);
    }
    Ok(String::from_utf8(result).expect("base62 is utf8"))
}

pub fn rank_after(last: Option<&str>) -> Result<String, RankError> {
    rank_between(last, None)
}

pub fn rank_before(first: Option<&str>) -> Result<String, RankError> {
    rank_between(None, first)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RankedItem {
    pub id: String,
    pub rank: String,
}

/// Rank placing `item_id` immediately after `after_id` (`None` = first) in a
/// list sorted by rank. `None` when the anchor vanished.
pub fn rank_for_placement(
    ordered: &[RankedItem],
    item_id: &str,
    after_id: Option<&str>,
) -> Result<Option<String>, RankError> {
    let items: Vec<&RankedItem> = ordered.iter().filter(|i| i.id != item_id).collect();
    match after_id {
        None => {
            let first = items.first().map(|i| i.rank.as_str());
            rank_between(None, first).map(Some)
        }
        Some(after) => {
            let Some(index) = items.iter().position(|i| i.id == after) else {
                return Ok(None);
            };
            let previous = Some(items[index].rank.as_str());
            let next = items.get(index + 1).map(|i| i.rank.as_str());
            rank_between(previous, next).map(Some)
        }
    }
}

/// Spacing rebalance: fixed-width base-62 sequence (width 5) + trailing `V`.
/// Preserves relative order and avoids trailing zero digits.
pub fn rebalance_ranks(ordered_ids: &[String]) -> Vec<(String, String)> {
    const WIDTH: usize = 5;
    ordered_ids
        .iter()
        .enumerate()
        .map(|(i, id)| {
            let mut n = i + 1;
            let mut digits = Vec::new();
            while n > 0 {
                digits.push(RANK_DIGITS.as_bytes()[n % BASE]);
                n /= BASE;
            }
            while digits.len() < WIDTH {
                digits.push(ZERO);
            }
            digits.reverse();
            digits.push(b'V');
            (
                id.clone(),
                String::from_utf8(digits).expect("base62 is utf8"),
            )
        })
        .collect()
}

pub fn compare_rank(a_rank: &str, a_id: &str, b_rank: &str, b_id: &str) -> std::cmp::Ordering {
    a_rank.cmp(b_rank).then_with(|| a_id.cmp(b_id))
}

pub fn ranks_are_ordered(ranks: &[String]) -> bool {
    if ranks.iter().any(|r| !is_valid_rank(r)) {
        return false;
    }
    ranks.windows(2).all(|w| w[0] < w[1])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appending_and_prepending_stay_ordered() {
        let first = rank_between(None, None).unwrap();
        assert_eq!(first, "V");
        let second = rank_after(Some(&first)).unwrap();
        assert!(second > first);
        let front = rank_before(Some(&first)).unwrap();
        assert!(front < first);
        assert!(is_valid_rank(&front));
        assert!(is_valid_rank(&second));
    }

    #[test]
    fn midpoint_between_dense_neighbors() {
        let a = "V";
        let b = "W";
        let mid = rank_between(Some(a), Some(b)).unwrap();
        assert!(a < mid.as_str() && mid.as_str() < b);
    }

    #[test]
    fn rejects_bad_bounds_and_zero_tail() {
        assert_eq!(
            rank_between(Some("b"), Some("a")),
            Err(RankError::OutOfOrder)
        );
        assert_eq!(
            rank_between(Some("a"), Some("a")),
            Err(RankError::OutOfOrder)
        );
        assert_eq!(rank_between(Some("V0"), None), Err(RankError::InvalidLower));
        assert_eq!(rank_between(Some("V!"), None), Err(RankError::InvalidLower));
        assert!(!is_valid_rank(""));
        assert!(!is_valid_rank("V0"));
    }

    #[test]
    fn placement_respects_anchor_and_missing_anchor() {
        let items = vec![
            RankedItem {
                id: "a".into(),
                rank: "A".into(),
            },
            RankedItem {
                id: "b".into(),
                rank: "B".into(),
            },
            RankedItem {
                id: "c".into(),
                rank: "C".into(),
            },
        ];
        let first = rank_for_placement(&items, "c", None).unwrap().unwrap();
        assert!(first.as_str() < "A");
        let after_b = rank_for_placement(&items, "a", Some("b")).unwrap().unwrap();
        assert!("B" < after_b.as_str() && after_b.as_str() < "C".to_string().as_str());
        assert_eq!(rank_for_placement(&items, "a", Some("zzz")).unwrap(), None);
    }

    #[test]
    fn rebalance_spaces_and_preserves_order() {
        let ids: Vec<String> = (0..10).map(|i| format!("id{i}")).collect();
        let ranks = rebalance_ranks(&ids);
        let values: Vec<String> = ranks.iter().map(|(_, r)| r.clone()).collect();
        assert!(ranks_are_ordered(&values));
        for (id, _) in &ranks {
            assert!(ids.contains(id));
        }
    }

    #[test]
    fn rejects_overflowing_midpoint() {
        let a = format!("{}1", "V".repeat(254));
        let b = format!("{}2", "V".repeat(254));
        assert!(is_valid_rank(&a) && is_valid_rank(&b));
        assert_eq!(rank_between(Some(&a), Some(&b)), Err(RankError::TooLong));
        let wide = rank_between(None, Some(&a)).unwrap();
        assert!(wide < a);
    }
}
