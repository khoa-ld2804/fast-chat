use tokio::sync::watch;

/// Progress callback: `(bytes_sent, total_bytes)`.
pub type ProgressFn<'a> = &'a mut (dyn FnMut(u64, u64) + Send);

/// Convenience result alias for upload operations.
pub type UploadResult<T> = Result<T, UploadError>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UploadError {
    /// Client-side constraint failure (stable contract reason string).
    Invalid(&'static str),
    Canceled,
    Io(String),
    Http {
        status: u16,
        body: String,
    },
    Protocol(String),
    UnsupportedScheme(String),
}

impl UploadError {
    pub fn code(&self) -> String {
        match self {
            UploadError::Invalid(code) => (*code).to_owned(),
            UploadError::Canceled => "canceled".into(),
            UploadError::Io(_) => "upload_io".into(),
            UploadError::Http { status, .. } => format!("upload_http_{status}"),
            UploadError::Protocol(_) => "upload_protocol".into(),
            UploadError::UnsupportedScheme(_) => "unsupported_scheme".into(),
        }
    }

    pub fn retryable(&self) -> bool {
        match self {
            UploadError::Invalid(_) | UploadError::Canceled | UploadError::UnsupportedScheme(_) => {
                false
            }
            UploadError::Io(_) | UploadError::Protocol(_) => true,
            UploadError::Http { status, .. } => *status == 408 || *status == 429 || *status >= 500,
        }
    }

    pub fn message(&self) -> String {
        match self {
            UploadError::Invalid(code) => (*code).to_owned(),
            UploadError::Canceled => "Upload canceled".into(),
            UploadError::Io(msg) => format!("Upload I/O error: {msg}"),
            UploadError::Http { status, body } => {
                if body.is_empty() {
                    format!("Upload failed with HTTP {status}")
                } else {
                    format!("Upload failed with HTTP {status}: {body}")
                }
            }
            UploadError::Protocol(msg) => format!("Upload protocol error: {msg}"),
            UploadError::UnsupportedScheme(what) => {
                format!("Unsupported upload transport: {what}")
            }
        }
    }
}

/// Cancellation handle shared with the UI. Cloned handles observe the same flag.
#[derive(Debug, Clone)]
pub struct UploadControl {
    tx: watch::Sender<bool>,
}

impl Default for UploadControl {
    fn default() -> Self {
        Self::new()
    }
}

impl UploadControl {
    pub fn new() -> Self {
        let (tx, _rx) = watch::channel(false);
        Self { tx }
    }

    pub fn cancel(&self) {
        // `send_replace` updates the stored value even with no active receivers.
        self.tx.send_replace(true);
    }

    pub fn is_cancelled(&self) -> bool {
        *self.tx.borrow()
    }

    /// Resolves once cancelled (or if already cancelled).
    pub async fn wait_cancelled(&self) {
        let mut rx = self.tx.subscribe();
        if *rx.borrow() {
            return;
        }
        while rx.changed().await.is_ok() {
            if *rx.borrow() {
                return;
            }
        }
        std::future::pending::<()>().await;
    }
}

/// Upload lifecycle for a single composer attachment.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UploadStage {
    /// Validated locally, waiting to start.
    Pending,
    /// Presigned PUT in flight (or about to start).
    Uploading,
    /// Object PUT succeeded, `CompleteUpload` pending.
    Completing,
    /// Server returned a ready attachment.
    Ready,
    /// Failed and may be retried when `retryable` is true.
    Failed,
    /// User cancelled; explicit retry is allowed.
    Canceled,
}

impl UploadStage {
    pub fn label(self) -> &'static str {
        match self {
            UploadStage::Pending => "pending",
            UploadStage::Uploading => "uploading",
            UploadStage::Completing => "completing",
            UploadStage::Ready => "ready",
            UploadStage::Failed => "failed",
            UploadStage::Canceled => "canceled",
        }
    }
}
