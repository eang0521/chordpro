import { useState } from 'react';
import { deleteMyAccount } from '../hooks/useAuth';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { CONTACT_EMAIL, PRIVACY_UPDATED } from '../lib/siteInfo';
import { setStatsOptedOut, statsOptedOut } from '../lib/analytics';

interface Props {
  /** The signed-in person's email, or null when signed out (then there's no account to delete). */
  email: string | null;
}

/** What the site keeps, where, and how to remove it, in plain words. */
export function PrivacyPage({ email }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [notCounted, setNotCounted] = useState(statsOptedOut);
  const [deleted, setDeleted] = useState(false);

  return (
    <main className="panel privacy-page">
      <h2>Privacy</h2>
      <p className="hint">Last updated {PRIVACY_UPDATED}</p>

      <p>
        R4E Worship is a free chord chart maker. It has no ads, sells nothing, and shares nothing about you with anyone. Here is
        everything it keeps, and how to remove it.
      </p>

      <h3>In your browser</h3>
      <p>
        The site uses no cookies. It keeps a few things in your browser&rsquo;s own storage, on your device: the song you&rsquo;re
        writing while signed out, your sign-in (if you sign in), and settings such as light or dark mode, sort orders, print
        choices and a picture you upload for slides. None of it leaves your device unless you save it to an account. Clearing this
        site&rsquo;s data in your browser removes all of it.
      </p>

      <h3>If you make an account</h3>
      <p>
        Your account is your email address and a password. Your songs and sets are saved with it so you can open them on any
        device, and only you can see them. Two things you choose to share are visible to others: songs published to{' '}
        <strong>Public songs</strong> can be read by anyone, and a set you share by link can be opened by anyone who has the link,
        until you stop sharing it. Your email is used only to sign you in and to send account emails (confirming your address,
        resetting your password).
      </p>

      <h3>The visit counter</h3>
      <p>
        To see how the site is used, it counts visits itself, without any analytics company. For each screen you open it records
        which screen it was (with any song or set id taken out), the time, the site that sent you (only its name, such as
        google.com), your type of device, browser, operating system, language and time zone, and whether you were signed in. It
        also counts a few actions: downloading a file, printing, presenting slides and creating an account.
      </p>
      <p>
        It does <strong>not</strong> record your IP address, your name or email, your account, or anything you type. Your browser
        is told apart from others only by a random code it keeps in its own storage, so the counts can&rsquo;t be tied to you. Only
        the site&rsquo;s owner sees the totals.
      </p>
      <p>
        Nothing is counted if your browser sends a &ldquo;do not track&rdquo; or Global Privacy Control signal. You can also turn the
        counter off for this browser here:
      </p>
      <label className="privacy-optout">
        <input
          type="checkbox"
          checked={notCounted}
          onChange={(e) => {
            setStatsOptedOut(e.target.checked);
            setNotCounted(e.target.checked);
          }}
        />
        Don&rsquo;t count my visits from this browser
      </label>

      <h3>Who else handles it</h3>
      <p>
        The site is hosted by <strong>Vercel</strong>, and accounts, songs, sets and visit counts are stored by{' '}
        <strong>Supabase</strong>, which also sends the account emails. Like any web host, they see your IP address in order to
        deliver the site to you, and may keep it briefly in their own logs. Nothing else on the site comes from anywhere else: no
        ads, no outside trackers, no fonts or scripts from other companies.
      </p>

      <h3>Deleting your account</h3>
      {deleted && (
        <p className="privacy-deleted" role="status">
          Your account and everything in it have been deleted, and you&rsquo;re signed out.
        </p>
      )}
      {email ? (
        <>
          <p>
            Deleting your account removes it and every song and set in it, straight away and for good. Songs you published stay in
            Public songs without your name; remove them from their own pages first if you want them gone too.
          </p>
          <button className="secondary danger" onClick={() => setConfirming(true)}>
            Delete my account&hellip;
          </button>
        </>
      ) : deleted ? null : (
        <p>
          Sign in, then come back to this page to find <strong>Delete my account</strong>. It removes your account and every song
          and set in it.
        </p>
      )}

      <h3>Questions</h3>
      <p>
        Write to{' '}
        <a href={`mailto:${CONTACT_EMAIL}`} className="privacy-email">
          {CONTACT_EMAIL}
        </a>{' '}
        with any question about your data, or if you can&rsquo;t delete your account yourself. If this page changes, the date at the
        top will too.
      </p>

      {confirming && email && (
        <DeleteAccountDialog
          email={email}
          onDeleted={() => {
            setConfirming(false);
            setDeleted(true);
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </main>
  );
}

function DeleteAccountDialog({ email, onDeleted, onClose }: { email: string; onDeleted: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState(false);
  useEscapeKey(busy ? null : onClose);
  const matches = typed.trim().toLowerCase() === email.toLowerCase();

  async function remove() {
    setBusy(true);
    setError(false);
    try {
      await deleteMyAccount();
      onDeleted();
    } catch {
      setError(true);
      setBusy(false);
    }
  }

  return (
    <div className="arrangement-overlay" onClick={busy ? undefined : onClose}>
      <div className="arrangement-panel dialog-panel" role="dialog" aria-modal="true" aria-labelledby="delete-account-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="delete-account-title">Delete your account?</h2>
        <p className="hint">
          This deletes <strong>{email}</strong> and every song and set in it. It can&rsquo;t be undone. Download anything you want to
          keep first.
        </p>
        <label className="privacy-confirm">
          Type your email to confirm
          <input type="email" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" disabled={busy} autoFocus />
        </label>
        {error && <p className="hint library-error">Couldn&rsquo;t delete your account. Check your connection and try again.</p>}
        <div className="actions">
          <button className="danger-solid" onClick={() => void remove()} disabled={!matches || busy}>
            {busy ? 'Deleting…' : 'Delete my account'}
          </button>
          <button className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
