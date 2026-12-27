import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../context/auth-context.js';
import { api } from '../lib/api.js';

export default function Login() {
  const { user, login } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const from = location.state?.from?.pathname ?? '/listings';

  if (user && !submitting) return <Navigate to={from} replace />;

  const handleLogin = async () => {
    setError('');
    setSubmitting(true);
    try {
      await login();
      const profile = await api('/users/me');
      if (!profile.year) {
        navigate('/onboarding', { replace: true, state: { from } });
      } else {
        navigate(from, { replace: true });
      }
    } catch (err) {
      setSubmitting(false);
      if (err.code === 'auth/popup-closed-by-user') {
        setError('Sign-in was canceled. Please try again.');
      } else {
        setError(err.message || 'Unable to sign in. Please try again.');
      }
    }
  };

  return (
    <div className="mx-auto max-w-sm rounded-xl bg-white p-8 text-center shadow">
      <h1 className="text-2xl font-bold">Sign in</h1>
      <p className="mt-2 text-sm text-gray-600">Only @ucsd.edu accounts can use TritonNest.</p>
      <button
        onClick={handleLogin}
        disabled={submitting}
        className="bg-triton-navy mt-6 w-full rounded-lg px-4 py-2 font-semibold text-white"
      >
        Sign in with UCSD Google account
      </button>
      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
    </div>
  );
}
