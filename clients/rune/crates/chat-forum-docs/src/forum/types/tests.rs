use super::*;
use crate::error::ErrorCode;

#[test]
fn title_rules() {
    assert_eq!(validate_post_title("  hello  ").unwrap(), "hello");
    assert_eq!(
        validate_post_title(&"é".repeat(160))
            .unwrap()
            .chars()
            .count(),
        160
    );
    let too_long = validate_post_title(&"a".repeat(161)).unwrap_err();
    assert_eq!(too_long.reason, "post_title_too_long");
    assert_eq!(too_long.limit, Some(160));
    assert_eq!(
        validate_post_title("   ").unwrap_err().reason,
        "invalid_post_title"
    );
    assert_eq!(
        validate_post_title("a\nb").unwrap_err().reason,
        "invalid_post_title"
    );
}

#[test]
fn body_and_comment_rules() {
    assert!(validate_post_body("").is_ok());
    assert!(validate_post_body(&"a".repeat(10_000)).is_ok());
    assert_eq!(
        validate_post_body(&"a".repeat(10_001)).unwrap_err().reason,
        "post_body_too_long"
    );
    assert_eq!(
        validate_post_body("bad\0body").unwrap_err().reason,
        "post_body_invalid"
    );
    assert!(validate_comment_body("hi\nthere\t!").is_ok());
    assert_eq!(
        validate_comment_body("   ").unwrap_err().reason,
        "comment_body_empty"
    );
    assert_eq!(
        validate_comment_body("").unwrap_err().reason,
        "comment_body_empty"
    );
    assert_eq!(
        validate_comment_body(&"a".repeat(4_001))
            .unwrap_err()
            .reason,
        "comment_body_too_long"
    );
}

#[test]
fn tag_rules() {
    let ok = validate_tags(&[" question ".into(), "bug".into()]).unwrap();
    assert_eq!(ok, vec!["question", "bug"]);
    assert_eq!(
        validate_tags(&["a".into(), "a".into()]).unwrap_err().reason,
        "invalid_tag"
    );
    assert_eq!(
        validate_tags(&["two words".into()]).unwrap_err().reason,
        "invalid_tag"
    );
    let many: Vec<String> = (0..6).map(|i| i.to_string()).collect();
    let err = validate_tags(&many).unwrap_err();
    assert_eq!(err.reason, "too_many_tags");
    assert_eq!(err.code, ErrorCode::InvalidArgument);
    assert_eq!(err.limit, Some(5));
}

#[test]
fn enum_round_trips() {
    assert_eq!(ForumPostSort::from_proto(0).unwrap(), ForumPostSort::Top);
    assert_eq!(ForumPostSort::from_proto(2).unwrap(), ForumPostSort::New);
    assert!(ForumPostSort::from_proto(9).is_err());
    assert_eq!(ForumVoteValue::from_proto(0).unwrap(), ForumVoteValue::None);
    assert_eq!(
        ForumVoteValue::Up.toggled(ForumVoteValue::Down),
        ForumVoteValue::Down
    );
    assert_eq!(
        ForumVoteValue::Up.toggled(ForumVoteValue::Up),
        ForumVoteValue::None
    );
    assert!(ForumTargetType::from_proto(0).is_err());
}
