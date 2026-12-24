import React, { useState } from 'react';

const API_BASE = (import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000').replace(/\/$/, '');

export default function AuthGate({ onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('Prefer not to say');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const body =
        mode === 'login'
          ? { email, password }
          : { email, password, nickname, dob, gender };

      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Auth failed');

      localStorage.setItem('soulapp_token', data.token);
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ maxWidth: 420, margin: '40px auto', padding: 24, borderRadius: 16, background: '#14141c', color: '#fff' }}>
      <h2 style={{ marginBottom: 6 }}>SoulApp</h2>
      <p style={{ opacity: 0.75, marginTop: 0 }}>
        {mode === 'login' ? 'Apne Gmail se login karo' : 'Naya account banao (DOB & Name ke saath)'}
      </p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button type="button" onClick={() => setMode('login')} style={{ flex: 1, padding: 8 }}>Login</button>
        <button type="button" onClick={() => setMode('signup')} style={{ flex: 1, padding: 8 }}>Sign Up</button>
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <input type="email" required placeholder="Gmail / Email" value={email} onChange={(e) => setEmail(e.target.value)} style={{ padding: 10 }} />
        <input type="password" required minLength={6} placeholder="Password (min 6 chars)" value={password} onChange={(e) => setPassword(e.target.value)} style={{ padding: 10 }} />

        {mode === 'signup' && (
          <>
            <input type="text" required placeholder="Tumhara Naam" value={nickname} onChange={(e) => setNickname(e.target.value)} style={{ padding: 10 }} />
            <input type="date" required value={dob} onChange={(e) => setDob(e.target.value)} style={{ padding: 10 }} />
            <select value={gender} onChange={(e) => setGender(e.target.value)} style={{ padding: 10 }}>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Other">Other</option>
              <option value="Prefer not to say">Prefer not to say</option>
            </select>
          </>
        )}

        {error && <div style={{ color: '#ff6b6b', fontSize: 14 }}>{error}</div>}
        <button type="submit" disabled={loading} style={{ padding: 12, fontWeight: 600 }}>
          {loading ? 'Ruko...' : mode === 'login' ? 'Login' : 'Create Account'}
        </button>
      </form>
    </div>
  );
}
