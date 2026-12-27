import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';

const YEAR_OPTIONS = ['1st', '2nd', '3rd', '4th', '5th+'];

export default function ProfilePage() {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    displayName: '',
    major: '',
    year: '1st',
    bio: '',
  });

  useEffect(() => {
    let active = true;
    api('/users/me')
      .then((data) => {
        if (!active) return;
        setProfile(data);
        setForm({
          displayName: data.displayName ?? '',
          major: data.major ?? '',
          year: data.year ?? '1st',
          bio: data.bio ?? '',
        });
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load profile.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleStartEdit = () => {
    setError('');
    setForm({
      displayName: profile.displayName ?? '',
      major: profile.major ?? '',
      year: profile.year ?? '1st',
      bio: profile.bio ?? '',
    });
    setIsEditing(true);
  };

  const handleCancel = () => {
    setError('');
    setIsEditing(false);
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const trimmedName = form.displayName.trim();
      const trimmedMajor = form.major.trim();
      if (!trimmedName || !trimmedMajor) {
        setError('Name and major are required');
        return;
      }
      const updated = await api('/users/me', {
        method: 'PATCH',
        body: {
          displayName: trimmedName,
          major: trimmedMajor,
          year: form.year,
          bio: form.bio.trim(),
        },
      });
      setProfile(updated);
      setIsEditing(false);
    } catch (err) {
      setError(err.message || 'Could not save changes. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-md rounded-xl bg-white p-8 text-center text-sm text-gray-500 shadow">
        Loading profile...
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="mx-auto max-w-md rounded-xl bg-white p-8 text-center text-sm text-red-600 shadow">
        {error || 'Profile not found.'}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md rounded-xl bg-white p-8 shadow">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {profile.displayName || 'Your Profile'}
          </h1>
          <p className="mt-1 text-sm text-gray-600">{profile.email}</p>
          <span className="mt-2 inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-triton-blue">
            Verified UCSD
          </span>
        </div>

        {!isEditing && (
          <button
            type="button"
            onClick={handleStartEdit}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Edit profile
          </button>
        )}
      </div>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

      {isEditing ? (
        <form onSubmit={handleSave} className="mt-6 space-y-4">
          <label className="block text-sm font-medium text-gray-700">
            Name
            <input
              type="text"
              value={form.displayName}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
              required
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </label>

          <label className="block text-sm font-medium text-gray-700">
            Major
            <input
              type="text"
              value={form.major}
              onChange={(e) => setForm({ ...form, major: e.target.value })}
              required
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
            />
          </label>

          <div>
            <span className="block text-sm font-medium text-gray-700">Year</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {YEAR_OPTIONS.map((year) => (
                <button
                  key={year}
                  type="button"
                  aria-pressed={form.year === year}
                  onClick={() => setForm({ ...form, year })}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                    form.year === year
                      ? 'bg-triton-navy text-white'
                      : 'bg-gray-100 text-gray-800 hover:bg-gray-200'
                  }`}
                >
                  {year}
                </button>
              ))}
            </div>
          </div>

          <label className="block text-sm font-medium text-gray-700">
            Bio
            <textarea
              value={form.bio}
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
              rows={3}
              maxLength={1000}
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
            />
            <p className="mt-1 text-right text-xs text-gray-500">{form.bio.length}/1000</p>
          </label>

          <div className="flex gap-2 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="bg-triton-navy flex-1 rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save changes'}
            </button>
            <button
              type="button"
              onClick={handleCancel}
              disabled={saving}
              className="rounded-lg border border-gray-300 px-4 py-2 font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <dl className="mt-6 space-y-4 border-t border-gray-100 pt-6 text-sm">
          <div>
            <dt className="font-medium text-gray-500">Year</dt>
            <dd className="mt-0.5 text-gray-900">{profile.year || 'Not set'}</dd>
          </div>
          <div>
            <dt className="font-medium text-gray-500">Major</dt>
            <dd className="mt-0.5 text-gray-900">{profile.major || 'Not set'}</dd>
          </div>
          <div>
            <dt className="font-medium text-gray-500">Bio</dt>
            <dd className="mt-0.5 whitespace-pre-wrap text-gray-900">
              {profile.bio || 'No bio yet.'}
            </dd>
          </div>
        </dl>
      )}

      {/* TODO: Roommate lifestyle preferences section */}
    </div>
  );
}
