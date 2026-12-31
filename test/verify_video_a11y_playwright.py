#!/usr/bin/env python3
"""Playwright DOM & accessibility verification for showcase video players."""

import argparse
import functools
import http.server
import os
import pathlib
import socketserver
import sys
import threading
from playwright.sync_api import sync_playwright

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
DOCS_DIR = REPO_ROOT / "docs"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionResetError):
            pass


def start_server(directory: pathlib.Path):
    handler = functools.partial(QuietHandler, directory=str(directory))
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, f"http://127.0.0.1:{port}"


def verify_page(browser, base_url: str, rel_url: str, page_key: str, source_buttons: list[str], screenshots_dir: pathlib.Path | None):
    url = f"{base_url}{rel_url}"

    # 1. Verify DOM labels, text alternatives, video switching, modal navigation, and transcript reset
    context = browser.new_context(viewport={"width": 1280, "height": 900})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url, wait_until="networkidle")
    page.wait_for_selector("#grid .card")

    # Main video checks
    main_label = page.get_attribute("#main-video", "aria-label")
    main_desc = page.get_attribute("#main-video", "aria-describedby")
    main_controls = page.get_attribute("#main-video", "controls")
    assert main_label and "40/40" in main_label, f"{page_key}: unexpected #main-video aria-label={main_label!r}"
    assert main_desc == "main-video-transcript-summary", f"{page_key}: unexpected #main-video aria-describedby={main_desc!r}"
    assert main_controls is not None, f"{page_key}: #main-video must have controls"

    # Expand main transcript and verify non-empty structured text alternative
    assert not page.eval_on_selector("#main-video-transcript", "el => el.open")
    page.click("#main-video-transcript-summary")
    assert page.eval_on_selector("#main-video-transcript", "el => el.open")
    main_summary_text = page.text_content("#main-video-transcript-summary") or ""
    main_body_text = page.text_content("#main-video-transcript-body") or ""
    assert "40 missions" in main_summary_text, f"{page_key}: missing mission count in summary: {main_summary_text!r}"
    assert "Active time:" in main_body_text and "undefined" not in main_body_text, f"{page_key}: invalid main transcript body: {main_body_text!r}"

    if screenshots_dir:
        page.screenshot(path=str(screenshots_dir / f"{page_key}_main_transcript.png"))

    # Switch video sources and confirm aria-label & transcript update
    seen_labels = {main_label}
    for btn_id in source_buttons[1:]:
        page.click(f"#{btn_id}")
        updated_label = page.get_attribute("#main-video", "aria-label")
        assert updated_label and updated_label not in seen_labels, f"{page_key}: #{btn_id} did not update aria-label"
        seen_labels.add(updated_label)

    # Modal video checks (no autoplay attribute, labels, transcript, prev/next, close reset)
    assert page.get_attribute("#m-video", "autoplay") is None, f"{page_key}: #m-video must not have autoplay attribute"
    assert page.get_attribute("#m-video", "aria-describedby") == "m-video-transcript-summary"
    assert page.get_attribute("#m-video", "controls") is not None

    page.click("#grid .card:first-child")
    page.wait_for_function("() => document.getElementById('clip-modal').open === true")

    m_label_1 = page.get_attribute("#m-video", "aria-label")
    assert m_label_1 and "#01" in m_label_1 and "localhost" in m_label_1, f"{page_key}: unexpected modal aria-label={m_label_1!r}"

    page.click("#m-video-transcript-summary")
    assert page.eval_on_selector("#m-video-transcript", "el => el.open")
    m_body_1 = page.text_content("#m-video-transcript-body") or ""
    assert "Controller config:" in m_body_1 and "undefined" not in m_body_1, f"{page_key}: invalid modal transcript: {m_body_1!r}"

    if screenshots_dir:
        page.screenshot(path=str(screenshots_dir / f"{page_key}_modal_transcript.png"))

    # Navigate to next mission while modal is open
    page.click("#m-next")
    m_label_2 = page.get_attribute("#m-video", "aria-label")
    assert m_label_2 and "#02" in m_label_2 and m_label_2 != m_label_1, f"{page_key}: #m-next did not update #m-video aria-label"

    # Close modal and verify transcript resets to closed
    page.click("#m-close")
    page.wait_for_function("() => document.getElementById('clip-modal').open === false")
    assert not page.eval_on_selector("#m-video-transcript", "el => el.open"), f"{page_key}: modal transcript did not reset on close"

    assert not errors, f"{page_key}: uncaught page errors: {errors}"
    context.close()

    # 2. Verify reduced-motion playback guard: #m-video stays paused under prefers-reduced-motion: reduce
    rm_context = browser.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
    rm_page = rm_context.new_page()
    rm_errors = []
    rm_page.on("pageerror", lambda e: rm_errors.append(str(e)))
    rm_page.goto(url, wait_until="networkidle")
    rm_page.wait_for_selector("#grid .card")

    # Instrument HTMLMediaElement.prototype.play to verify it is never called
    rm_page.evaluate("""() => {
      window.__playCalls = 0;
      const origPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function(...args) {
        window.__playCalls += 1;
        return origPlay.apply(this, args);
      };
    }""")

    rm_page.click("#grid .card:first-child")
    rm_page.wait_for_function("() => document.getElementById('clip-modal').open === true")
    rm_page.wait_for_timeout(300)

    rm_state = rm_page.evaluate("""() => ({
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      playCalls: window.__playCalls,
      paused: document.getElementById('m-video').paused,
      hasAutoplay: document.getElementById('m-video').hasAttribute('autoplay'),
    })""")
    assert rm_state["reducedMotion"] is True, f"{page_key}: reduced_motion media query did not match"
    assert rm_state["hasAutoplay"] is False, f"{page_key}: #m-video must not have autoplay"
    assert rm_state["playCalls"] == 0, f"{page_key}: play() was called {rm_state['playCalls']} times under reduced motion"
    assert rm_state["paused"] is True, f"{page_key}: #m-video must remain paused under reduced motion"
    assert not rm_errors, f"{page_key}: uncaught reduced-motion page errors: {rm_errors}"

    rm_context.close()
    print(f"PASS: {rel_url} (labels, transcripts, switching, modal nav, close reset, reduced-motion guard)")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshots-dir", type=pathlib.Path, default=None)
    args = parser.parse_args()
    if args.screenshots_dir:
        args.screenshots_dir.mkdir(parents=True, exist_ok=True)

    httpd, base_url = start_server(DOCS_DIR)
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                verify_page(
                    browser,
                    base_url,
                    "/index.html",
                    "index",
                    ["src-web", "src-active", "src-full"],
                    args.screenshots_dir,
                )
                verify_page(
                    browser,
                    base_url,
                    "/archive/v1-404201.html",
                    "v1",
                    ["src-active", "src-full"],
                    args.screenshots_dir,
                )
            finally:
                browser.close()
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
