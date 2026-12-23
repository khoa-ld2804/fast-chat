/* Chat store test facade: installs the shared resolve hook/harness first, then
 * loads the grouped test suites so all existing test names stay registered. */
import "./chat-store/harness.ts";
import "./chat-store/core-flows.ts";
import "./chat-store/search-chrome.ts";
import "./chat-store/sidebar-workspace.ts";
import "./chat-store/selector-cases.ts";
