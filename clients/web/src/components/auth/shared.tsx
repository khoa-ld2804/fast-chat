/** Public facade for auth shared primitives; re-exports their owning modules. */
export { authLinkClass, authTextButtonClass } from "./shared/authLinkStyles";
export { AuthShell, PreviewFootnote } from "./shared/AuthShell";
export { AuthCard, type AuthCardProps } from "./shared/AuthCard";
export {
  AuthField,
  PasswordField,
  FieldInlineButton,
  type AuthFieldProps,
} from "./shared/AuthFields";
export {
  AuthAlert,
  AuthFeedback,
  type AuthAlertTone,
} from "./shared/AuthAlerts";
export { AuthResultPanel } from "./shared/AuthResultPanel";
export { SignedInCard } from "./shared/SignedInCard";
export { AuthLinkButton, AuthSubmit } from "./shared/AuthButtons";
export { AuthDivider } from "./shared/AuthDivider";
export { AuthLoading } from "./shared/AuthLoading";
export { CopyButton } from "./shared/CopyButton";
