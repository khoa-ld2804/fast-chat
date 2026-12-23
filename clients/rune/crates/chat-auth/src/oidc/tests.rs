    use super::*;
    use crate::error::AuthErrorReason;
    use std::io::{Read, Write};
    use std::net::TcpStream;
    use std::time::{Duration, Instant};

    #[test]
    fn parses_strict_native_and_https_callbacks() {
        let cb =
            parse_oidc_callback("http://127.0.0.1:4567/callback?state=s1&code=cta_abc123").unwrap();
        assert_eq!(cb.code.as_deref(), Some("cta_abc123"));
        assert_eq!(cb.state.as_deref(), Some("s1"));
        assert!(!cb.is_linked());

        let cb = parse_oidc_callback("http://127.0.0.1:4567/callback?state=s1&error=access_denied")
            .unwrap();
        assert_eq!(cb.error.as_deref(), Some("access_denied"));

        let cb = parse_oidc_callback("https://chat.example/auth/callback#state=s1&code=cta_xyz")
            .unwrap();
        assert_eq!(cb.code.as_deref(), Some("cta_xyz"));
        assert_eq!(cb.state.as_deref(), Some("s1"));

        let cb = parse_oidc_callback("https://chat.example/auth/callback?linked=ok").unwrap();
        assert!(cb.is_linked());
    }

    #[test]
    fn rejects_bare_relative_custom_scheme_and_malformed_params() {
        for bad in [
            "/callback?code=cta_abc",
            "?code=cta_abc",
            "fastchat://auth/callback?state=s1&code=cta_abc",
            "chat://auth/callback?code=cta_abc",
            "http://evil.example/callback?state=s1&code=cta_abc",
            "http://127.0.0.1/callback?state=s1&code=cta_abc",
            "http://127.0.0.1:4567/other?state=s1&code=cta_abc",
            "https://chat.example/other?code=cta_abc",
            "http://127.0.0.1:4567/callback?code=cta_abc",
            "http://127.0.0.1:4567/callback?state=s1&code=cta_a&code=cta_b",
            "http://127.0.0.1:4567/callback?state=s1&code=cta_a&extra=1",
            "http://127.0.0.1:4567/callback?state=s1&linked=true",
            "http://127.0.0.1:4567/callback?state=s1&linked=1",
            "http://127.0.0.1:4567/callback?state=s1&code=notprefixed",
            "http://127.0.0.1:4567/callback?state=s1&code=cta_a&linked=ok",
            "http://127.0.0.1:4567/callback?state=s1&error=%3Cscript%3E",
            "http://127.0.0.1:4567/callback?state=s1&error=x&code=cta_a",
        ] {
            assert!(parse_oidc_callback(bad).is_err(), "accepted {bad}");
        }
        assert!(!is_auth_callback_uri("fastchat://auth/callback?code=x"));
        assert!(is_auth_callback_uri("https://x.test/auth/callback"));
        assert!(!is_auth_callback_uri("fastchat://channel/123"));
        assert!(validate_deep_link_callback("https://x.test/auth/callback").is_ok());
        assert!(validate_deep_link_callback("fastchat://auth/callback").is_err());
        assert!(
            validate_callback_origin("https://app.example/auth/callback", "https://app.example")
                .is_ok()
        );
        assert!(
            validate_callback_origin("https://evil.example/auth/callback", "https://app.example")
                .is_err()
        );
    }

    #[test]
    fn builds_start_urls_and_preserves_link_ticket() {
        let url = oidc_login_start_url(
            "http://127.0.0.1:58080/",
            "dev",
            "http://127.0.0.1:9000/callback?state=abc",
        )
        .unwrap();
        assert!(url.starts_with("http://127.0.0.1:58080/auth/oidc/dev/start?"));
        assert!(url.contains("intent=login"));
        let link = with_link_redirect(
            "https://core.example/auth/oidc/dev/start?intent=link&link_ticket=t1&redirect_uri=old",
            "http://127.0.0.1:9000/callback?state=abc",
        )
        .unwrap();
        assert!(link.contains("intent=link"));
        assert!(link.contains("link_ticket=t1"));
        assert!(
            link.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A9000%2Fcallback%3Fstate%3Dabc")
        );
        assert_eq!(link.matches("redirect_uri=").count(), 1);
        assert!(
            oidc_login_start_url(
                "https://core.example",
                "dev",
                "http://localhost:9000/callback"
            )
            .is_err()
        );
        assert!(
            with_link_redirect(
                "http://core.example/auth/oidc/dev/start",
                "http://127.0.0.1:9/callback"
            )
            .is_err()
        );
    }

    fn split_listener(listener: &CallbackListener) -> (u16, String) {
        let port: u16 = listener
            .redirect_uri
            .trim_start_matches("http://127.0.0.1:")
            .split(['/', '?'])
            .next()
            .unwrap()
            .parse()
            .unwrap();
        (port, listener.state_nonce().to_owned())
    }

    #[test]
    fn loopback_waits_for_callback_and_ignores_favicon() {
        let listener = CallbackListener::bind_default().unwrap();
        let (port, state) = split_listener(&listener);
        let handle = std::thread::spawn(move || {
            let mut first = TcpStream::connect(("127.0.0.1", port)).unwrap();
            first
                .write_all(
                    format!("GET /favicon.ico HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n")
                        .as_bytes(),
                )
                .unwrap();
            let mut sink = [0u8; 256];
            let _ = first.read(&mut sink);
            let mut second = TcpStream::connect(("127.0.0.1", port)).unwrap();
            second
                .write_all(
                    format!(
                        "GET /callback?state={state}&code=cta_loop HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n"
                    )
                    .as_bytes(),
                )
                .unwrap();
            let _ = second.read(&mut sink);
        });
        let cb = listener.wait(Duration::from_secs(3)).unwrap();
        handle.join().unwrap();
        assert_eq!(cb.code.as_deref(), Some("cta_loop"));
    }

    #[test]
    fn loopback_bounces_fragment_and_rejects_bad_host_method_state_and_xss() {
        let listener = CallbackListener::bind_default().unwrap();
        let (port, state) = split_listener(&listener);
        let state_for_assert = state.clone();
        let handle = std::thread::spawn(move || {
            let mut sink = [0u8; 2048];
            // Wrong host is rejected and does not finish the flow.
            let mut bad_host = TcpStream::connect(("127.0.0.1", port)).unwrap();
            bad_host
                .write_all(
                    format!(
                        "GET /callback?state={state}&error=oidc_failed HTTP/1.1\r\nHost: evil.test\r\n\r\n"
                    )
                    .as_bytes(),
                )
                .unwrap();
            let _ = bad_host.read(&mut sink);
            // Wrong method rejected.
            let mut post = TcpStream::connect(("127.0.0.1", port)).unwrap();
            post.write_all(
                format!(
                    "POST /callback?state={state}&code=cta_x HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n"
                )
                .as_bytes(),
            )
            .unwrap();
            let _ = post.read(&mut sink);
            // Wrong state ignored (does not cancel the real flow).
            let mut wrong_state = TcpStream::connect(("127.0.0.1", port)).unwrap();
            wrong_state
                .write_all(
                    format!(
                        "GET /callback?state=wrong&code=cta_x HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n"
                    )
                    .as_bytes(),
                )
                .unwrap();
            let _ = wrong_state.read(&mut sink);
            // First request without fragment gets the bounce page.
            let mut bounce = TcpStream::connect(("127.0.0.1", port)).unwrap();
            bounce
                .write_all(
                    format!(
                        "GET /callback?state={state} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n"
                    )
                    .as_bytes(),
                )
                .unwrap();
            let n = bounce.read(&mut sink).unwrap();
            let body = String::from_utf8_lossy(&sink[..n]).into_owned();
            assert!(body.contains("location.hash"), "{body}");
            // Bounced error with HTML payload must be rejected by strict parsing
            // and never reflected into the response page.
            let mut xss = TcpStream::connect(("127.0.0.1", port)).unwrap();
            xss.write_all(
                format!(
                    "GET /callback?state={state}&frag=error%3D%3Cscript%3Ealert(1)%3C%2Fscript%3E HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n"
                )
                .as_bytes(),
            )
            .unwrap();
            let n = xss.read(&mut sink).unwrap();
            let body = String::from_utf8_lossy(&sink[..n]).into_owned();
            assert!(!body.contains("<script>alert"), "{body}");
            // Valid bounced error finishes with fixed HTML.
            let mut err = TcpStream::connect(("127.0.0.1", port)).unwrap();
            err.write_all(
                format!(
                    "GET /callback?state={state}&frag=error%3Doidc_failed HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n"
                )
                .as_bytes(),
            )
            .unwrap();
            let _ = err.read(&mut sink);
        });
        let cb = listener.wait(Duration::from_secs(3)).unwrap();
        handle.join().unwrap();
        assert_eq!(cb.error.as_deref(), Some("oidc_failed"));
        assert_eq!(cb.state.as_deref(), Some(state_for_assert.as_str()));
    }

    #[test]
    fn loopback_times_out_calmly_and_cancels() {
        let listener = CallbackListener::bind_default().unwrap();
        let cancel = listener.cancel_handle().unwrap();
        let started = std::time::Instant::now();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(30));
            cancel.cancel();
        });
        let err = listener.wait(Duration::from_millis(2000)).unwrap_err();
        assert_eq!(err.reason, AuthErrorReason::OidcFailed);
        assert!(started.elapsed() < Duration::from_millis(1000));
    }

    #[test]
    fn poll_callback_returns_none_until_ready() {
        let listener = CallbackListener::bind_default().unwrap();
        assert!(listener.poll_callback().unwrap().is_none());
        let (port, state) = split_listener(&listener);
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream
            .write_all(
                format!(
                    "GET /callback?state={state}&code=cta_poll HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n"
                )
                .as_bytes(),
            )
            .unwrap();
        let deadline = Instant::now() + Duration::from_secs(2);
        let cb = loop {
            if let Some(cb) = listener.poll_callback().unwrap() {
                break cb;
            }
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(2));
        };
        assert_eq!(cb.code.as_deref(), Some("cta_poll"));
    }
