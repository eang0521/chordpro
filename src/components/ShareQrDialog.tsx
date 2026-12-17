import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface Props {
  /** The address the code opens: the set's share link. */
  url: string;
  /** The set's name, for the downloaded file's name. */
  name: string;
  onClose: () => void;
}

// Always dark on white, in either theme: phone cameras read that best, and so does a printout.
const QR_COLORS = { dark: '#000000', light: '#ffffff' };

/** A QR code for a set's share link, to show on a screen or print, so a phone can open the set. */
export function ShareQrDialog({ url, name, onClose }: Props) {
  useEscapeKey(onClose);
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let current = true;
    QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: QR_COLORS })
      .then((made) => current && setSvg(made))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [url]);

  async function download() {
    try {
      const png = await QRCode.toDataURL(url, { width: 1024, margin: 2, errorCorrectionLevel: 'M', color: QR_COLORS });
      const a = document.createElement('a');
      a.href = png;
      a.download = `${name.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim() || 'Set'} - QR code.png`;
      a.click();
    } catch {
      setFailed(true);
    }
  }

  function copy() {
    navigator.clipboard
      .writeText(url)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  }

  return (
    <div className="arrangement-overlay" onClick={onClose}>
      <div className="arrangement-panel dialog-panel" role="dialog" aria-modal="true" aria-labelledby="share-qr-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="share-qr-title">Scan to open this set</h2>
        <p className="hint">Anyone who scans it can see and print the set, signed in or not.</p>
        {svg ? (
          <div className="share-qr" role="img" aria-label={`QR code for ${url}`} dangerouslySetInnerHTML={{ __html: svg }} />
        ) : (
          !failed && <p className="hint">Making the code&hellip;</p>
        )}
        {failed && <p className="hint library-error">Couldn&rsquo;t make the QR code.</p>}
        <p className="share-qr-url">
          <a href={url} target="_blank" rel="noreferrer">
            {url}
          </a>
        </p>
        <div className="actions">
          <button type="button" onClick={() => void download()} disabled={!svg}>
            Download PNG
          </button>
          <button type="button" className="secondary" onClick={copy}>
            {copied ? 'Link copied' : 'Copy link'}
          </button>
          <button type="button" className="secondary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
