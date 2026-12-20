/**
 * Printing a PDF straight from the page, without downloading it first: the PDF is loaded into a
 * hidden frame and the browser's print dialog opened on it, so what prints is exactly the PDF
 * that Download PDF gives.
 *
 * iPhones and iPads can't print a PDF from inside a page, so there the PDF opens in a new tab
 * instead, to print from the Share button. That tab has to be opened straight from the click (a
 * tab opened later, once the PDF is made, is blocked as a pop-up), so a print starts with
 * beginPrint, before the PDF is made, and finishes with the job's print once it is.
 */

import { trackAction } from './analytics';

export interface PrintJob {
  /** Prints the finished PDF (or, on an iPhone or iPad, shows it in the tab opened for it). */
  print(pdf: Blob): void;
  /** Gives up: the PDF couldn't be made. Closes the tab opened for it, if there is one. */
  cancel(): void;
}

function isIOS(): boolean {
  // iPadOS reports itself as a Mac, but a Mac has no touch screen.
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// The frame the last PDF was printed from. It's kept until the next print, since removing it
// while the print dialog is still open would close the dialog in some browsers.
let lastFrame: { iframe: HTMLIFrameElement; url: string } | null = null;

function printInFrame(pdf: Blob) {
  if (lastFrame) {
    lastFrame.iframe.remove();
    URL.revokeObjectURL(lastFrame.url);
  }
  const url = URL.createObjectURL(pdf);
  const iframe = document.createElement('iframe');
  // Out of sight, but not display: none, which stops some browsers loading the PDF viewer at all.
  iframe.style.cssText = 'position: fixed; right: 0; bottom: 0; width: 0; height: 0; border: 0;';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  iframe.onload = () => {
    // A moment for the PDF viewer to finish setting up after the frame loads.
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        // The browser won't print from a frame: show the PDF in a tab to print from there.
        window.open(url, '_blank');
      }
    }, 100);
  };
  iframe.src = url;
  document.body.appendChild(iframe);
  lastFrame = { iframe, url };
}

/** Starts printing a PDF that's still being made. Call it straight from the click. */
export function beginPrint(): PrintJob {
  trackAction('print');
  if (!isIOS()) return { print: printInFrame, cancel: () => {} };

  const tab = window.open('', '_blank');
  if (tab) tab.document.title = 'Making PDF…';
  return {
    print(pdf) {
      const url = URL.createObjectURL(pdf);
      if (tab && !tab.closed) tab.location.href = url;
      else window.location.href = url;
    },
    cancel() {
      tab?.close();
    },
  };
}
