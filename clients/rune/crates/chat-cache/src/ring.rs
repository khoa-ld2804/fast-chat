//! Fixed-capacity ring buffers with an optional byte budget and spill-out.
//!
//! Unlike `Vec`/`BTreeMap` growth, a [`RingBuffer`] never holds more than
//! `capacity` items or (optionally) more than `byte_budget` weighted bytes.
//! Pushing into a full ring pops the oldest item(s) and returns them as
//! `evicted`, so callers can persist cold data (for example with
//! [`crate::DiskCache::store_room`]) without a second scan of the store.

use std::collections::VecDeque;

/// Outcome of a ring push.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RingPush<T> {
    /// Oldest items removed to satisfy capacity/byte limits, oldest first.
    pub evicted: Vec<T>,
    /// The pushed item itself when it cannot be stored (zero capacity or
    /// weight larger than the whole byte budget). Existing items are kept.
    pub rejected: Option<T>,
}

impl<T> RingPush<T> {
    fn empty() -> Self {
        Self {
            evicted: Vec::new(),
            rejected: None,
        }
    }
}

/// Bounded FIFO ring: once full, each push evicts the oldest item.
#[derive(Debug, Clone)]
pub struct RingBuffer<T> {
    items: VecDeque<(T, usize)>,
    capacity: usize,
    byte_budget: Option<usize>,
    bytes: usize,
}

impl<T> RingBuffer<T> {
    /// Ring bounded only by item count. Capacity `0` stores nothing.
    pub fn new(capacity: usize) -> Self {
        Self {
            items: VecDeque::new(),
            capacity,
            byte_budget: None,
            bytes: 0,
        }
    }

    /// Ring bounded by both item count and total weight (e.g. approx bytes).
    pub fn with_byte_budget(capacity: usize, byte_budget: usize) -> Self {
        Self {
            items: VecDeque::new(),
            capacity,
            byte_budget: Some(byte_budget),
            bytes: 0,
        }
    }

    pub fn capacity(&self) -> usize {
        self.capacity
    }

    pub fn len(&self) -> usize {
        self.items.len()
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    /// Sum of caller-supplied weights currently stored.
    pub fn bytes(&self) -> usize {
        self.bytes
    }

    pub fn byte_budget(&self) -> Option<usize> {
        self.byte_budget
    }

    /// Oldest item.
    pub fn front(&self) -> Option<&T> {
        self.items.front().map(|(item, _)| item)
    }

    /// Newest item.
    pub fn back(&self) -> Option<&T> {
        self.items.back().map(|(item, _)| item)
    }

    /// Indexed from oldest (`0`) to newest.
    pub fn get(&self, index: usize) -> Option<&T> {
        self.items.get(index).map(|(item, _)| item)
    }

    /// Iterate oldest to newest.
    pub fn iter(&self) -> impl DoubleEndedIterator<Item = &T> + ExactSizeIterator {
        self.items.iter().map(|(item, _)| item)
    }

    /// Mutable iteration. Stored byte weights are not recomputed: callers
    /// that change an item's size must use [`Self::retain`] (or re-insert) so
    /// [`Self::bytes`] stays accurate.
    pub fn iter_mut(&mut self) -> impl DoubleEndedIterator<Item = &mut T> {
        self.items.iter_mut().map(|(item, _)| item)
    }

    /// Push an item with its weight; returns evicted items for optional spill.
    ///
    /// An item whose weight exceeds the entire byte budget (or any item when
    /// capacity is 0) is returned in `rejected` and does not disturb existing
    /// items.
    pub fn push<F>(&mut self, item: T, weight: F) -> RingPush<T>
    where
        F: FnOnce(&T) -> usize,
    {
        let w = weight(&item);
        if self.capacity == 0 || self.byte_budget.is_some_and(|budget| w > budget) {
            return RingPush {
                evicted: Vec::new(),
                rejected: Some(item),
            };
        }
        let mut outcome = RingPush::empty();
        let budget_fits = |bytes: usize| -> bool {
            match self.byte_budget {
                Some(budget) => bytes.checked_add(w).is_some_and(|total| total <= budget),
                None => bytes.checked_add(w).is_some(),
            }
        };
        while self.items.len() >= self.capacity || !budget_fits(self.bytes) {
            let Some((old, old_weight)) = self.items.pop_front() else {
                break;
            };
            self.bytes -= old_weight;
            outcome.evicted.push(old);
        }
        self.items.push_back((item, w));
        self.bytes += w;
        outcome
    }

    pub fn pop_front(&mut self) -> Option<T> {
        let (item, weight) = self.items.pop_front()?;
        self.bytes -= weight;
        Some(item)
    }

    pub fn pop_back(&mut self) -> Option<T> {
        let (item, weight) = self.items.pop_back()?;
        self.bytes -= weight;
        Some(item)
    }

    pub fn clear(&mut self) {
        self.items.clear();
        self.bytes = 0;
    }

    /// Drop items for which `keep` returns false, preserving order and
    /// recomputing stored bytes with `weight`.
    pub fn retain<F, W>(&mut self, mut keep: F, mut weight: W)
    where
        F: FnMut(usize, &T) -> bool,
        W: FnMut(&T) -> usize,
    {
        let mut index = 0usize;
        let mut bytes = 0usize;
        self.items.retain_mut(|(item, w)| {
            let keep_it = keep(index, item);
            index += 1;
            if keep_it {
                *w = weight(item);
                bytes = bytes.saturating_add(*w);
            }
            keep_it
        });
        self.bytes = bytes;
    }
}

impl<T> Default for RingBuffer<T> {
    fn default() -> Self {
        Self::new(1)
    }
}

impl<T> IntoIterator for RingBuffer<T> {
    type Item = T;
    type IntoIter = std::iter::Map<
        std::collections::vec_deque::IntoIter<(T, usize)>,
        fn((T, usize)) -> T,
    >;

    fn into_iter(self) -> Self::IntoIter {
        self.items.into_iter().map(|(item, _)| item)
    }
}

/// A sequence-keyed ring for room messages: accepts strictly increasing
/// `seq` values (`seq > 0`) and evicts the lowest seqs first under a count
/// cap and/or byte budget. Stale or duplicate seqs are returned as rejected.
#[derive(Debug, Clone)]
pub struct SeqRing<T> {
    inner: RingBuffer<(i64, T)>,
}

impl<T> SeqRing<T> {
    pub fn new(capacity: usize) -> Self {
        Self {
            inner: RingBuffer::new(capacity),
        }
    }

    pub fn with_byte_budget(capacity: usize, byte_budget: usize) -> Self {
        Self {
            inner: RingBuffer::with_byte_budget(capacity, byte_budget),
        }
    }

    pub fn capacity(&self) -> usize {
        self.inner.capacity()
    }

    pub fn len(&self) -> usize {
        self.inner.len()
    }

    pub fn is_empty(&self) -> bool {
        self.inner.is_empty()
    }

    pub fn bytes(&self) -> usize {
        self.inner.bytes()
    }

    /// Highest (newest) seq, if any.
    pub fn last_seq(&self) -> Option<i64> {
        self.inner.back().map(|(seq, _)| *seq)
    }

    /// Lowest (oldest) seq, if any.
    pub fn first_seq(&self) -> Option<i64> {
        self.inner.front().map(|(seq, _)| *seq)
    }

    /// Push `(seq, value)`. `seq` must be greater than the current last seq
    /// and positive; otherwise `rejected` carries the item back unchanged.
    pub fn push<F>(&mut self, seq: i64, value: T, weight: F) -> RingPush<(i64, T)>
    where
        F: FnOnce(&T) -> usize,
    {
        if seq <= 0 || self.last_seq().is_some_and(|last| seq <= last) {
            return RingPush {
                evicted: Vec::new(),
                rejected: Some((seq, value)),
            };
        }
        // Measure the value through a temporary wrapper without cloning it:
        // RingBuffer weighs the tuple, so wrap the weight closure to ignore
        // the seq and apply it to the payload.
        let mut weight = Some(weight);
        let outcome = self.inner.push((seq, value), |(_, v)| {
            (weight.take().expect("weight called once"))(v)
        });
        RingPush {
            evicted: outcome.evicted,
            rejected: outcome.rejected,
        }
    }

    /// Oldest to newest.
    pub fn iter(&self) -> impl DoubleEndedIterator<Item = (i64, &T)> + ExactSizeIterator {
        self.inner.iter().map(|(seq, value)| (*seq, value))
    }

    pub fn get(&self, seq: i64) -> Option<&T> {
        // Ring is kept in seq order; scan is fine for small message rings.
        self.inner
            .iter()
            .find(|(stored, _)| *stored == seq)
            .map(|(_, value)| value)
    }

    /// Values with `seq >= from_seq`, oldest first.
    pub fn since(&self, from_seq: i64) -> impl Iterator<Item = (i64, &T)> {
        self.iter().filter(move |(seq, _)| *seq >= from_seq)
    }

    pub fn pop_oldest(&mut self) -> Option<(i64, T)> {
        self.inner.pop_front()
    }

    pub fn pop_newest(&mut self) -> Option<(i64, T)> {
        self.inner.pop_back()
    }

    pub fn clear(&mut self) {
        self.inner.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_evicts_oldest_at_capacity_and_reports_spill() {
        let mut ring = RingBuffer::new(3);
        assert!(ring.push(1, |_| 1).evicted.is_empty());
        assert!(ring.push(2, |_| 1).evicted.is_empty());
        assert!(ring.push(3, |_| 1).evicted.is_empty());
        let out = ring.push(4, |_| 1);
        assert_eq!(out.evicted, vec![1]);
        assert!(out.rejected.is_none());
        assert_eq!(ring.iter().copied().collect::<Vec<_>>(), vec![2, 3, 4]);
        assert_eq!(ring.len(), 3);
        assert_eq!(ring.front(), Some(&2));
        assert_eq!(ring.back(), Some(&4));
        assert_eq!(ring.get(1), Some(&3));
        assert_eq!(ring.pop_front(), Some(2));
        assert_eq!(ring.len(), 2);
        assert_eq!(ring.pop_back(), Some(4));
        assert_eq!(ring.len(), 1);
    }

    #[test]
    fn ring_byte_budget_evicts_multiple_items() {
        let mut ring = RingBuffer::with_byte_budget(10, 10);
        assert!(ring.push("aa", |s| s.len()).evicted.is_empty()); // 2
        assert!(ring.push("bbbb", |s| s.len()).evicted.is_empty()); // 6
        assert_eq!(ring.bytes(), 6);
        // Need 5 more -> evict "aa" (2), total 6 - 2 + 5 = 9 <= 10.
        let out = ring.push("ccccc", |s| s.len());
        assert_eq!(out.evicted, vec!["aa"]);
        assert_eq!(ring.bytes(), 9);
        // Next 3 bytes: evict "bbbb" (4) -> 9 - 4 + 3 = 8.
        let out = ring.push("ddd", |s| s.len());
        assert_eq!(out.evicted, vec!["bbbb"]);
        assert_eq!(ring.iter().copied().collect::<Vec<_>>(), vec!["ccccc", "ddd"]);
        assert_eq!(ring.bytes(), 8);
    }

    #[test]
    fn ring_rejects_oversized_or_zero_capacity_without_evicting() {
        let mut ring = RingBuffer::with_byte_budget(2, 5);
        ring.push("abc", |s| s.len());
        let out = ring.push("toolong", |s| s.len());
        assert!(out.evicted.is_empty());
        assert_eq!(out.rejected, Some("toolong"));
        assert_eq!(ring.iter().copied().collect::<Vec<_>>(), vec!["abc"]);
        assert_eq!(ring.bytes(), 3);

        let mut zero = RingBuffer::<u8>::new(0);
        let out = zero.push(7, |_| 1);
        assert_eq!(out.rejected, Some(7));
        assert!(zero.is_empty());
        assert_eq!(zero.bytes(), 0);
    }

    #[test]
    fn ring_retain_recomputes_bytes() {
        let mut ring = RingBuffer::with_byte_budget(4, 100);
        for n in 1..=4 {
            ring.push(n, |n| *n as usize);
        }
        assert_eq!(ring.bytes(), 10);
        ring.retain(|_, n| n % 2 == 0, |n| *n as usize);
        assert_eq!(ring.iter().copied().collect::<Vec<_>>(), vec![2, 4]);
        assert_eq!(ring.bytes(), 6);
        ring.clear();
        assert!(ring.is_empty());
        assert_eq!(ring.bytes(), 0);
    }

    #[test]
    fn ring_iter_mut_and_double_ended() {
        let mut ring = RingBuffer::new(3);
        for n in 0..3 {
            ring.push(n, |_| 1);
        }
        for n in ring.iter_mut() {
            *n *= 10;
        }
        assert_eq!(ring.iter().rev().copied().collect::<Vec<_>>(), vec![20, 10, 0]);
    }

    #[test]
    fn seq_ring_enforces_increasing_positive_seqs() {
        let mut ring = SeqRing::new(3);
        assert!(ring.is_empty());
        assert!(ring.push(0, "zero", |_| 1).rejected.is_some());
        assert!(ring.push(5, "five", |_| 1).evicted.is_empty());
        let dup = ring.push(5, "dup", |_| 1);
        assert_eq!(dup.rejected, Some((5, "dup")));
        let stale = ring.push(4, "stale", |_| 1);
        assert_eq!(stale.rejected, Some((4, "stale")));
        assert!(ring.push(7, "seven", |_| 1).evicted.is_empty());
        assert!(ring.push(9, "nine", |_| 1).evicted.is_empty());
        assert_eq!(ring.first_seq(), Some(5));
        assert_eq!(ring.last_seq(), Some(9));
        let out = ring.push(11, "eleven", |_| 1);
        assert_eq!(out.evicted, vec![(5, "five")]);
        assert_eq!(ring.get(7), Some(&"seven"));
        assert_eq!(ring.get(5), None);
        assert_eq!(
            ring.since(8).map(|(seq, v)| (seq, *v)).collect::<Vec<_>>(),
            vec![(9, "nine"), (11, "eleven")]
        );
        assert_eq!(ring.iter().map(|(s, _)| s).collect::<Vec<_>>(), vec![7, 9, 11]);
        assert_eq!(ring.pop_oldest(), Some((7, "seven")));
        assert_eq!(ring.pop_newest(), Some((11, "eleven")));
        assert_eq!(ring.len(), 1);
    }

    #[test]
    fn seq_ring_byte_budget_and_oversized_item() {
        let mut ring = SeqRing::with_byte_budget(8, 10);
        ring.push(1, "aaaa", |s| s.len()); // 4
        ring.push(2, "bbbb", |s| s.len()); // 8
        assert_eq!(ring.bytes(), 8);
        // Oversized payload is rejected without disturbing existing items.
        let out = ring.push(3, "0123456789xx", |s| s.len());
        assert_eq!(out.rejected, Some((3, "0123456789xx")));
        assert!(out.evicted.is_empty());
        assert_eq!(ring.len(), 2);
        // Fits by evicting seq 1 only.
        let out = ring.push(4, "ccccc", |s| s.len());
        assert_eq!(out.evicted, vec![(1, "aaaa")]);
        assert_eq!(ring.len(), 2);
        assert!(ring.bytes() <= 10);
    }
}
