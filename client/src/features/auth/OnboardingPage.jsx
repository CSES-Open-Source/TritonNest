import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useNavigate, useLocation } from 'react-router';

const YEAR_OPTIONS = ['1st', '2nd', '3rd', '4th', '5th+'];

export default function OnboardingPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname ?? location.state?.from ?? '/listings';

  const [selectedYear, setSelectedYear] = useState('1st');
  const [displayName, setDisplayName] = useState('');
  const [major, setMajor] = useState('');
  const [bio, setBio] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const trimmedMajor = major.trim();
      const trimmedName = displayName.trim();
      if (!trimmedMajor || !trimmedName) {
        setError('Name and major are required');
        return;
      }
      await api('/users/me', {
        method: 'PATCH',
        body: {
          displayName: trimmedName,
          major: trimmedMajor,
          year: selectedYear,
          bio: bio.trim(),
        },
      });
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message || 'Could not save your profile, please try again');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mx-auto max-w-md space-y-4 rounded-xl bg-white p-8 shadow"
    >
      <h1 className="text-2xl font-bold">Complete your profile</h1>

      <label className="block text-sm font-medium text-gray-700">
        Name
        <input
          type="text"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          required
          className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
        />
      </label>

      <label className="block text-sm font-medium text-gray-700">
        Major
        <input
          type="text"
          value={major}
          onChange={(e) => setMajor(e.target.value)}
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
              aria-pressed={selectedYear === year}
              onClick={() => setSelectedYear(year)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                selectedYear === year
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
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          rows={3}
          maxLength={1000}
          className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2"
        />
        <p className="mt-1 text-right text-xs text-gray-500">{bio.length}/1000</p>
      </label>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={submitting}
        className="bg-triton-navy w-full rounded-lg px-4 py-2 font-semibold text-white disabled:opacity-50"
      >
        {submitting ? 'Saving...' : 'Save and continue'}
      </button>
    </form>
  );
}
