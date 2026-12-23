import React, { useState } from 'react';
import { uploadFile } from '../lib/uploadEngine.ts';
import { hasSupabaseConfig, supabase } from '../lib/supabase.ts';

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export default function UniversalUploader() {
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploadedUrl, setUploadedUrl] = useState('');

  async function handleUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || busy) return;

    setBusy(true);
    setProgress(0);
    setUploadedUrl('');
    setStatus('Preparing upload...');

    try {
      if (!hasSupabaseConfig || !supabase) {
        throw new Error(
          'Cloud storage is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable uploads.'
        );
      }
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) {
        throw new Error('Please sign in first.');
      }

      const result = await uploadFile(file, data.user.id, (update) => {
        setProgress(update.percentage);
        setStatus(update.status);
      });

      setUploadedUrl(isSafeHttpUrl(result.url) ? result.url : '');
      setStatus('Upload successful!');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Upload failed.');
    } finally {
      setBusy(false);
      event.target.value = '';
    }
  }

  return (
    <div className="w-full rounded-2xl border border-neutral-200 dark:border-neutral-800 p-5 space-y-4">
      <h2 className="text-xl font-bold">Upload to Vusani</h2>
      <p className="text-sm text-gray-500 dark:text-gray-400">
        Upload product pictures and videos using Wi-Fi or mobile data.
      </p>

      <input
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
        onChange={handleUpload}
        disabled={busy}
        className="w-full text-sm"
      />

      {busy && (
        <div className="space-y-2">
          <div className="h-3 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
            <div
              className="h-full bg-green-600 transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-sm tabular-nums">{progress}% uploaded</p>
        </div>
      )}

      {status && <p className="text-sm">{status}</p>}

      {uploadedUrl && (
        <a
          href={uploadedUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-green-600 underline text-sm font-medium"
        >
          View uploaded file
        </a>
      )}
    </div>
  );
}
