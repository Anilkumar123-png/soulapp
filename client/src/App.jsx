import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import {
  Send,
  Sparkles,
  X,
  Clock,
  User,
  Users,
  MessageCircle,
  UserPlus,
  Image as ImageIcon,
  Check,
  CheckCheck,
  Bell,
  Search,
  UserMinus,
  ShieldBan,
  ZoomIn,
  Copy,
} from 'lucide-react';

const SOCKET_URL = 'http://localhost:5000';
const AVATARS = ['😎', '🦊', '🐼', '🚀', '🎧', '🌙', '🔥', '✨'];
const VIBE_TAGS = ['Music', 'Late Night', 'Anime', 'Gaming', 'Travel', 'Deep Talks', 'Movies', 'Memes'];
const UID_REGEX = /^SOUL-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

function createClientUniqueId() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `SOUL-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

function getOrCreateUserId() {
  const stored = (localStorage.getItem('soul_user_id') || '').trim().toUpperCase();
  if (UID_REGEX.test(stored)) return stored;
  const fresh = createClientUniqueId();
  localStorage.setItem('soul_user_id', fresh);
  return fresh;
}

function formatLastSeen(ts) {
  if (!ts) return 'Offline';
  const diffSec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `Last seen ${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Last seen ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Last seen ${diffHr}h ago`;
  return `Last seen ${Math.floor(diffHr / 24)}d ago`;
}

export default function App() {
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [tab, setTab] = useState('match');

  const savedVibes = (() => {
    try {
      return JSON.parse(localStorage.getItem('soul_vibes') || '[]');
    } catch {
      return [];
    }
  })();

  const [myProfile, setMyProfile] = useState(() => ({
    id: getOrCreateUserId(),
    nickname: localStorage.getItem('soul_nick') || '',
    avatar: localStorage.getItem('soul_avatar') || AVATARS[0],
    photo: '',
    bio: localStorage.getItem('soul_bio') || 'Hey there! Let us vibe ✨',
    age: localStorage.getItem('soul_age') || '',
    gender: localStorage.getItem('soul_gender') || '',
    vibes: savedVibes,
  }));
  const [profileSaved, setProfileSaved] = useState(false);

  const [matchScreen, setMatchScreen] = useState('home');
  const [roomId, setRoomId] = useState(null);
  const [partner, setPartner] = useState(null);
  const [matchMessages, setMatchMessages] = useState([]);
  const [timeLeft, setTimeLeft] = useState(180);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [endMessage, setEndMessage] = useState('');

  const [allUsers, setAllUsers] = useState([]);
  const [requests, setRequests] = useState([]);
  const [friends, setFriends] = useState([]);
  const [sentRequests, setSentRequests] = useState([]);
  const [unreadCounts, setUnreadCounts] = useState({});

  const [searchQuery, setSearchQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState('All');
  const [onlineOnly, setOnlineOnly] = useState(false);

  const [activeFriend, setActiveFriend] = useState(null);
  const activeFriendRef = useRef(null);
  const [dmMessages, setDmMessages] = useState([]);
  const [dmPartnerTyping, setDmPartnerTyping] = useState(false);
  const [inputText, setInputText] = useState('');
  const [selectedImage, setSelectedImage] = useState(null);
  const [zoomedImage, setZoomedImage] = useState(null);

  const messagesEndRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const dmTypingTimeoutRef = useRef(null);

  useEffect(() => {
    activeFriendRef.current = activeFriend;
  }, [activeFriend]);

  useEffect(() => {
    const newSocket = io(SOCKET_URL, {
      reconnectionAttempts: 5,
      timeout: 5000,
    });
    setSocket(newSocket);

    newSocket.on('connect', () => {
      setConnected(true);
      setStatusMsg('');
      const uid = getOrCreateUserId();
      const savedNick = localStorage.getItem('soul_nick');
      if (savedNick) {
        let vibes = [];
        try {
          vibes = JSON.parse(localStorage.getItem('soul_vibes') || '[]');
        } catch {
          vibes = [];
        }
        newSocket.emit('register_profile', {
          id: uid,
          nickname: savedNick,
          avatar: localStorage.getItem('soul_avatar') || AVATARS[0],
          bio: localStorage.getItem('soul_bio') || 'Hey there! Let us vibe ✨',
          age: localStorage.getItem('soul_age') || '',
          gender: localStorage.getItem('soul_gender') || '',
          vibes,
        });
      }
    });

    newSocket.on('connect_error', () => {
      setConnected(false);
      setStatusMsg('Server (5000) se connect nahi ho pa raha. Backend check karo.');
    });

    newSocket.on('disconnect', () => setConnected(false));

    newSocket.on('profile_saved', (prof) => {
      setMyProfile(prof);
      localStorage.setItem('soul_user_id', prof.id);
      localStorage.setItem('soul_nick', prof.nickname);
      localStorage.setItem('soul_avatar', prof.avatar);
      localStorage.setItem('soul_bio', prof.bio);
      localStorage.setItem('soul_age', String(prof.age || ''));
      localStorage.setItem('soul_gender', prof.gender || '');
      localStorage.setItem('soul_vibes', JSON.stringify(prof.vibes || []));
      setProfileSaved(true);
      setStatusMsg('');
    });

    newSocket.on('users_updated', (list) => {
      setAllUsers(list);
      if (activeFriendRef.current) {
        const refreshed = list.find((u) => u.id === activeFriendRef.current.id);
        if (refreshed) setActiveFriend(refreshed);
      }
    });

    newSocket.on('requests_updated', (list) => setRequests(list));
    newSocket.on('friends_list', (list) => {
      setFriends(list);
      if (activeFriendRef.current && !list.some((f) => f.id === activeFriendRef.current.id)) {
        setActiveFriend(null);
      }
    });
    newSocket.on('unread_counts', (counts) => setUnreadCounts(counts || {}));

    newSocket.on('request_sent_ok', ({ toUserId }) => {
      setSentRequests((prev) => [...new Set([...prev, toUserId])]);
      setStatusMsg(`Friend request bhej di: ${toUserId}`);
    });

    newSocket.on('searching', () => {
      setMatchScreen('searching');
      setEndMessage('');
    });
    newSocket.on('search_cancelled', () => setMatchScreen('home'));
    newSocket.on('match_found', ({ roomId, partner }) => {
      setRoomId(roomId);
      setPartner(partner);
      setMatchMessages([]);
      setTimeLeft(180);
      setMatchScreen('chat');
    });
    newSocket.on('timer_update', ({ timeLeft }) => setTimeLeft(timeLeft));
    newSocket.on('receive_message', (msg) => {
      setMatchMessages((prev) => [...prev, msg]);
      setPartnerTyping(false);
    });
    newSocket.on('partner_typing', ({ isTyping }) => setPartnerTyping(isTyping));
    newSocket.on('match_ended', ({ reason }) => {
      setEndMessage(
        reason === 'time_up'
          ? 'Time is up! 3 minutes completed.'
          : reason === 'partner_left'
          ? 'Partner left the chat.'
          : 'Partner disconnected.'
      );
      setMatchScreen('home');
      setRoomId(null);
      setPartner(null);
    });

    newSocket.on('dm_history', ({ messages }) => setDmMessages(messages));
    newSocket.on('receive_dm', (msg) => {
      const currentFriend = activeFriendRef.current;
      const myId = getOrCreateUserId();
      const isForOpenChat =
        currentFriend &&
        ((msg.from === currentFriend.id && msg.to === myId) ||
          (msg.from === myId && msg.to === currentFriend.id));

      if (isForOpenChat) {
        setDmMessages((prev) => [...prev, msg]);
        if (msg.from === currentFriend.id) {
          newSocket.emit('mark_dm_seen', { friendId: currentFriend.id });
        }
      }
    });

    newSocket.on('dm_partner_typing', ({ fromUserId, isTyping }) => {
      if (activeFriendRef.current?.id === fromUserId) {
        setDmPartnerTyping(isTyping);
      }
    });

    newSocket.on('dm_seen', ({ byUserId }) => {
      if (activeFriendRef.current?.id === byUserId) {
        setDmMessages((prev) => prev.map((m) => (m.to === byUserId ? { ...m, seen: true } : m)));
      }
    });

    return () => newSocket.disconnect();
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [matchMessages, dmMessages, partnerTyping, dmPartnerTyping]);

  const copyUniqueId = async () => {
    try {
      await navigator.clipboard.writeText(myProfile.id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1500);
    } catch {
      setStatusMsg(`Unique ID: ${myProfile.id}`);
    }
  };

  const toggleVibe = (tag) => {
    setMyProfile((prev) => {
      const exists = prev.vibes?.includes(tag);
      if (exists) return { ...prev, vibes: prev.vibes.filter((v) => v !== tag) };
      if ((prev.vibes || []).length >= 5) return prev;
      return { ...prev, vibes: [...(prev.vibes || []), tag] };
    });
  };

  const handleSaveProfile = () => {
    const cleanId = getOrCreateUserId();
    const cleanProfile = {
      ...myProfile,
      id: cleanId,
      nickname: (myProfile.nickname || 'Anonymous').trim(),
      bio: (myProfile.bio || 'Hey there! Let us vibe ✨').trim(),
      vibes: myProfile.vibes || [],
    };

    setMyProfile(cleanProfile);
    localStorage.setItem('soul_user_id', cleanProfile.id);
    localStorage.setItem('soul_nick', cleanProfile.nickname);
    localStorage.setItem('soul_avatar', cleanProfile.avatar);
    localStorage.setItem('soul_bio', cleanProfile.bio);
    localStorage.setItem('soul_age', String(cleanProfile.age || ''));
    localStorage.setItem('soul_gender', cleanProfile.gender || '');
    localStorage.setItem('soul_vibes', JSON.stringify(cleanProfile.vibes));
    setProfileSaved(true);
    setTab('match');

    if (socket && connected) {
      socket.emit('register_profile', cleanProfile);
      setStatusMsg('');
    } else {
      setStatusMsg('Profile local save hui hai; server (5000) aate hi sync ho jayegi.');
    }
  };

  const handleImagePick = (e, isProfile = false) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setStatusMsg('Photo 2MB se chhoti rakho taaki fast send ho.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (isProfile) {
        setMyProfile((prev) => ({ ...prev, photo: reader.result }));
      } else {
        setSelectedImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleFindMatch = () => {
    if (!profileSaved) handleSaveProfile();
    socket?.emit('find_match');
  };

  const handleSendMatchMessage = (e) => {
    e.preventDefault();
    if ((!inputText.trim() && !selectedImage) || !roomId || !socket) return;
    const msg = {
      id: Date.now(),
      text: inputText.trim(),
      image: selectedImage,
      sender: 'me',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMatchMessages((prev) => [...prev, msg]);
    socket.emit('send_message', { roomId, text: inputText.trim(), image: selectedImage });
    setInputText('');
    setSelectedImage(null);
  };

  const handleSendDM = (e) => {
    e.preventDefault();
    if ((!inputText.trim() && !selectedImage) || !activeFriend || !socket) return;
    socket.emit('send_dm', {
      toUserId: activeFriend.id,
      text: inputText.trim(),
      image: selectedImage,
    });
    socket.emit('dm_typing', { toUserId: activeFriend.id, isTyping: false });
    setInputText('');
    setSelectedImage(null);
  };

  const openFriendChat = (friend) => {
    setActiveFriend(friend);
    setDmPartnerTyping(false);
    socket?.emit('load_dm', { friendId: friend.id });
  };

  const formatTime = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const isFriend = (uid) => friends.some((f) => f.id === uid);
  const totalUnread = Object.values(unreadCounts).reduce((sum, n) => sum + n, 0);
  const normalizedQuery = searchQuery.trim().toUpperCase();
  const exactIdMatch =
    UID_REGEX.test(normalizedQuery) && normalizedQuery !== myProfile.id
      ? allUsers.find((u) => u.id === normalizedQuery)
      : null;

  const filteredUsers = allUsers.filter((u) => {
    if (u.id === myProfile.id) return false;
    if (onlineOnly && !u.online) return false;
    if (genderFilter !== 'All' && u.gender !== genderFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${u.id} ${u.nickname} ${u.bio} ${(u.vibes || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col h-[720px]">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-violet-400" />
            <h1 className="text-xl font-bold tracking-tight">SoulApp</h1>
            <span
              className={`text-[10px] px-2 py-0.5 rounded-full ${
                connected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {connected ? 'Live' : 'Offline'}
            </span>
          </div>
          {tab === 'match' && matchScreen === 'chat' && (
            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1 text-xs font-mono bg-slate-800 px-3 py-1 rounded-full text-amber-300">
                <Clock className="w-3.5 h-3.5" />
                {formatTime(timeLeft)}
              </span>
              <button
                type="button"
                onClick={() => {
                  socket?.emit('leave_match', { roomId });
                  setMatchScreen('home');
                }}
                className="p-1.5 rounded-full bg-red-500/20 text-red-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {statusMsg && (
          <div className="px-4 py-2 text-xs bg-amber-500/15 border-b border-amber-500/30 text-amber-200 flex items-center justify-between">
            <span>{statusMsg}</span>
            <button type="button" onClick={() => setStatusMsg('')} className="ml-2">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto flex flex-col">
          {(!profileSaved || tab === 'profile') && (
            <div className="p-5 space-y-3.5">
              <h2 className="text-xl font-bold text-center">
                {profileSaved ? 'Edit Your Profile' : 'Apni Profile Sajao ✨'}
              </h2>

              <div className="bg-slate-800/80 border border-slate-700 rounded-2xl px-3.5 py-2.5 flex items-center justify-between">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Your Unique ID
                  </div>
                  <div className="font-mono text-xs text-violet-300">{myProfile.id}</div>
                </div>
                <button
                  type="button"
                  onClick={copyUniqueId}
                  className="text-xs bg-slate-700 hover:bg-slate-600 px-2.5 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedId ? 'Copied' : 'Copy'}
                </button>
              </div>

              <div className="flex flex-col items-center gap-1.5">
                {myProfile.photo ? (
                  <img
                    src={myProfile.photo}
                    alt="Profile"
                    className="w-20 h-20 rounded-full object-cover border-2 border-violet-500"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-full bg-slate-800 border-2 border-violet-500 flex items-center justify-center text-4xl">
                    {myProfile.avatar}
                  </div>
                )}
                <label className="text-xs text-violet-400 cursor-pointer hover:underline">
                  Upload Photo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImagePick(e, true)}
                  />
                </label>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {AVATARS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setMyProfile({ ...myProfile, avatar: item, photo: '' })}
                    className={`text-xl py-1.5 rounded-xl border ${
                      myProfile.avatar === item && !myProfile.photo
                        ? 'bg-violet-600/30 border-violet-400'
                        : 'bg-slate-800 border-slate-700'
                    }`}
                  >
                    {item}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={myProfile.nickname}
                onChange={(e) => setMyProfile({ ...myProfile, nickname: e.target.value })}
                placeholder="Your Nickname"
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-2 text-sm"
              />
              <textarea
                value={myProfile.bio}
                onChange={(e) => setMyProfile({ ...myProfile, bio: e.target.value })}
                placeholder="Write a cool bio..."
                rows={2}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-2 text-sm"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  value={myProfile.age}
                  onChange={(e) => setMyProfile({ ...myProfile, age: e.target.value })}
                  placeholder="Age"
                  className="w-1/2 bg-slate-800 border border-slate-700 rounded-xl px-4 py-2 text-sm"
                />
                <select
                  value={myProfile.gender}
                  onChange={(e) => setMyProfile({ ...myProfile, gender: e.target.value })}
                  className="w-1/2 bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-sm"
                >
                  <option value="">Gender</option>
                  <option value="Boy">Boy</option>
                  <option value="Girl">Girl</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <div className="text-xs text-slate-400 mb-1.5">Vibe Tags (up to 5)</div>
                <div className="flex flex-wrap gap-1.5">
                  {VIBE_TAGS.map((tag) => {
                    const active = (myProfile.vibes || []).includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleVibe(tag)}
                        className={`text-xs px-2.5 py-1 rounded-full border transition cursor-pointer ${
                          active
                            ? 'bg-violet-600/30 border-violet-400 text-violet-200'
                            : 'bg-slate-800 border-slate-700 text-slate-400'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={handleSaveProfile}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 font-semibold cursor-pointer"
              >
                Save Profile
              </button>
            </div>
          )}

          {profileSaved && tab === 'match' && (
            <div className="flex-1 flex flex-col">
              {matchScreen === 'home' && (
                <div className="flex-1 flex flex-col items-center justify-center p-6 gap-5">
                  <div className="text-center space-y-2">
                    <h2 className="text-2xl font-bold">Find Your Soul Match</h2>
                    <p className="text-slate-400 text-sm">
                      3-minute anonymous chat with photo sharing.
                    </p>
                  </div>
                  {endMessage && (
                    <div className="text-sm bg-slate-800 text-amber-300 px-4 py-2 rounded-xl">
                      {endMessage}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={handleFindMatch}
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 font-semibold cursor-pointer"
                  >
                    Find a Soul Match
                  </button>
                </div>
              )}

              {matchScreen === 'searching' && (
                <div className="flex-1 flex flex-col items-center justify-center gap-6 p-6">
                  <div className="w-20 h-20 rounded-full bg-violet-600/30 border-2 border-violet-400 flex items-center justify-center text-4xl animate-pulse">
                    {myProfile.avatar}
                  </div>
                  <p className="text-slate-300">Searching for a match...</p>
                  <button
                    type="button"
                    onClick={() => socket?.emit('cancel_search')}
                    className="px-6 py-2 rounded-xl bg-slate-800 text-sm"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {matchScreen === 'chat' && (
                <div className="flex-1 flex flex-col">
                  <div className="px-4 py-2.5 bg-slate-800/60 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xl">{partner?.avatar || '✨'}</span>
                      <div>
                        <div className="text-sm font-semibold">{partner?.nickname}</div>
                        <div className="text-xs text-emerald-400">
                          {partnerTyping ? 'typing...' : 'Connected'}
                        </div>
                      </div>
                    </div>
                    {partner?.id && !isFriend(partner.id) && (
                      <button
                        type="button"
                        onClick={() => socket?.emit('send_friend_request', { toUserId: partner.id })}
                        className="text-xs bg-violet-600 px-3 py-1 rounded-full flex items-center gap-1"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Add
                      </button>
                    )}
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {matchMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${msg.sender === 'me' ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[78%] p-2.5 rounded-2xl text-sm ${
                            msg.sender === 'me' ? 'bg-violet-600' : 'bg-slate-800'
                          }`}
                        >
                          {msg.image && (
                            <img
                              src={msg.image}
                              alt="sent"
                              onClick={() => setZoomedImage(msg.image)}
                              className="rounded-xl mb-1 max-h-48 object-cover cursor-zoom-in"
                            />
                          )}
                          {msg.text && <div>{msg.text}</div>}
                        </div>
                        <span className="text-[10px] text-slate-500 mt-1">{msg.timestamp}</span>
                      </div>
                    ))}
                    <div ref={messagesEndRef} />
                  </div>

                  {selectedImage && (
                    <div className="px-3 py-2 bg-slate-800 flex items-center justify-between">
                      <img src={selectedImage} alt="preview" className="h-12 rounded-lg" />
                      <button
                        type="button"
                        onClick={() => setSelectedImage(null)}
                        className="text-red-400"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  <form
                    onSubmit={handleSendMatchMessage}
                    className="p-3 border-t border-slate-800 flex items-center gap-2"
                  >
                    <label className="p-2 text-slate-400 hover:text-white cursor-pointer">
                      <ImageIcon className="w-5 h-5" />
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleImagePick(e, false)}
                      />
                    </label>
                    <input
                      type="text"
                      value={inputText}
                      onChange={(e) => {
                        setInputText(e.target.value);
                        socket?.emit('typing', { roomId, isTyping: true });
                        clearTimeout(typingTimeoutRef.current);
                        typingTimeoutRef.current = setTimeout(
                          () => socket?.emit('typing', { roomId, isTyping: false }),
                          1000
                        );
                      }}
                      placeholder="Type a message..."
                      className="flex-1 bg-slate-800 rounded-full px-4 py-2 text-sm"
                    />
                    <button type="submit" className="p-2.5 rounded-full bg-violet-600">
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}

          {profileSaved && tab === 'people' && (
            <div className="p-4 space-y-3">
              <h2 className="text-lg font-bold">People Discover</h2>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search SOUL-ID, name, bio, or vibe..."
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl pl-9 pr-3 py-2 text-sm"
                />
              </div>

              {UID_REGEX.test(normalizedQuery) && normalizedQuery !== myProfile.id && !exactIdMatch && (
                <div className="bg-slate-800/70 border border-slate-700 rounded-2xl p-3 flex items-center justify-between gap-2">
                  <div className="text-xs text-slate-300">
                    Direct ID <span className="font-mono text-violet-300">{normalizedQuery}</span> par request bhejein:
                  </div>
                  <button
                    type="button"
                    onClick={() => socket?.emit('send_friend_request', { toUserId: normalizedQuery })}
                    className="text-xs bg-violet-600 px-3 py-1.5 rounded-full shrink-0 cursor-pointer"
                  >
                    Send Request
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1.5 flex-wrap">
                {['All', 'Boy', 'Girl', 'Other'].map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGenderFilter(g)}
                    className={`text-xs px-2.5 py-1 rounded-full border cursor-pointer ${
                      genderFilter === g
                        ? 'bg-violet-600/30 border-violet-400 text-violet-200'
                        : 'bg-slate-800 border-slate-700 text-slate-400'
                    }`}
                  >
                    {g}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setOnlineOnly((v) => !v)}
                  className={`text-xs px-2.5 py-1 rounded-full border cursor-pointer ${
                    onlineOnly
                      ? 'bg-emerald-600/30 border-emerald-400 text-emerald-200'
                      : 'bg-slate-800 border-slate-700 text-slate-400'
                  }`}
                >
                  Online only
                </button>
              </div>

              {filteredUsers.length === 0 && (
                <p className="text-sm text-slate-500 text-center mt-8">
                  Koi matching user nahi mila.
                </p>
              )}

              {filteredUsers.map((u) => (
                <div
                  key={u.id}
                  className="bg-slate-800/80 border border-slate-700 p-3 rounded-2xl flex items-start gap-3"
                >
                  {u.photo ? (
                    <img src={u.photo} alt="" className="w-12 h-12 rounded-full object-cover shrink-0" />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-slate-700 flex items-center justify-center text-2xl shrink-0">
                      {u.avatar}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm flex items-center gap-1.5">
                      <span className="truncate">{u.nickname}</span>
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          u.online ? 'bg-emerald-400' : 'bg-slate-500'
                        }`}
                      />
                    </div>
                    <div className="font-mono text-[10px] text-violet-300">{u.id}</div>
                    <div className="text-[11px] text-slate-400">
                      {u.online ? 'Online' : formatLastSeen(u.lastSeen)}
                      {(u.age || u.gender) && ` • ${u.age} ${u.gender}`}
                    </div>
                    <div className="text-xs text-slate-300 truncate mt-0.5">{u.bio}</div>
                  </div>
                  <div className="flex flex-col gap-1.5 shrink-0">
                    {isFriend(u.id) ? (
                      <button
                        type="button"
                        onClick={() => {
                          setTab('chats');
                          openFriendChat(u);
                        }}
                        className="text-xs bg-emerald-600/20 text-emerald-300 px-3 py-1.5 rounded-full cursor-pointer"
                      >
                        Chat
                      </button>
                    ) : sentRequests.includes(u.id) ? (
                      <span className="text-xs text-slate-400 px-2 text-center">Sent</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => socket?.emit('send_friend_request', { toUserId: u.id })}
                        className="text-xs bg-violet-600 px-3 py-1.5 rounded-full flex items-center gap-1 cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Add
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => socket?.emit('block_user', { targetUserId: u.id })}
                      className="text-[10px] text-red-400 hover:underline flex items-center justify-center gap-0.5 cursor-pointer"
                    >
                      <ShieldBan className="w-3 h-3" /> Block
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {profileSaved && tab === 'requests' && (
            <div className="p-4 space-y-3">
              <h2 className="text-lg font-bold">Friend Requests</h2>
              {requests.length === 0 && (
                <p className="text-sm text-slate-500 text-center mt-10">No pending requests.</p>
              )}
              {requests.map((r) => (
                <div
                  key={r.id}
                  className="bg-slate-800 border border-slate-700 p-3 rounded-2xl flex items-center gap-3"
                >
                  <div className="w-10 h-10 rounded-full bg-slate-700 flex items-center justify-center text-xl">
                    {r.fromUser?.avatar || '✨'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm">{r.fromUser?.nickname}</div>
                    <div className="font-mono text-[10px] text-violet-300">{r.from}</div>
                    <div className="text-xs text-slate-400 truncate">{r.fromUser?.bio}</div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        socket?.emit('respond_friend_request', { requestId: r.id, accept: true })
                      }
                      className="p-2 rounded-full bg-emerald-600 text-white cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        socket?.emit('respond_friend_request', { requestId: r.id, accept: false })
                      }
                      className="p-2 rounded-full bg-red-600/30 text-red-400 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {profileSaved && tab === 'chats' && (
            <div className="flex-1 flex flex-col">
              {!activeFriend ? (
                <div className="p-4 space-y-3">
                  <h2 className="text-lg font-bold">Friends & Messages</h2>
                  {friends.length === 0 && (
                    <p className="text-sm text-slate-500 text-center mt-10">
                      Abhi koi friend nahi hai. People tab se ya Unique ID se request bhejo!
                    </p>
                  )}
                  {friends.map((f) => {
                    const unread = unreadCounts[f.id] || 0;
                    return (
                      <div
                        key={f.id}
                        className="bg-slate-800 border border-slate-700 p-3 rounded-2xl flex items-center gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => openFriendChat(f)}
                          className="flex-1 flex items-center gap-3 text-left cursor-pointer min-w-0"
                        >
                          <div className="relative">
                            {f.photo ? (
                              <img
                                src={f.photo}
                                alt=""
                                className="w-11 h-11 rounded-full object-cover"
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-full bg-slate-700 flex items-center justify-center text-2xl">
                                {f.avatar}
                              </div>
                            )}
                            <span
                              className={`w-2.5 h-2.5 rounded-full absolute bottom-0 right-0 border border-slate-800 ${
                                f.online ? 'bg-emerald-400' : 'bg-slate-500'
                              }`}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-sm flex items-center gap-2">
                              <span className="truncate">{f.nickname}</span>
                              {unread > 0 && (
                                <span className="bg-violet-600 text-white text-[10px] px-2 py-0.5 rounded-full">
                                  {unread}
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[10px] text-violet-300 truncate">{f.id}</div>
                            <div className="text-xs text-slate-400 truncate">
                              {f.online ? 'Online' : formatLastSeen(f.lastSeen)}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          title="Remove Friend"
                          onClick={() => socket?.emit('remove_friend', { friendId: f.id })}
                          className="p-2 rounded-lg text-slate-400 hover:text-amber-300 hover:bg-slate-700/60 cursor-pointer"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Block User"
                          onClick={() => socket?.emit('block_user', { targetUserId: f.id })}
                          className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-700/60 cursor-pointer"
                        >
                          <ShieldBan className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex-1 flex flex-col">
                  <div className="px-4 py-2.5 bg-slate-800/70 flex items-center justify-between">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveFriend(null);
                          setDmPartnerTyping(false);
                        }}
                        className="text-xs text-violet-400 mr-1 cursor-pointer"
                      >
                        ← Back
                      </button>
                      <span className="text-xl">{activeFriend.avatar}</span>
                      <div className="min-w-0">
                        <div className="font-semibold text-sm truncate">{activeFriend.nickname}</div>
                        <div className="text-[11px] text-emerald-400">
                          {dmPartnerTyping
                            ? 'typing...'
                            : activeFriend.online
                            ? 'Online'
                            : formatLastSeen(activeFriend.lastSeen)}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Remove Friend"
                        onClick={() => socket?.emit('remove_friend', { friendId: activeFriend.id })}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-amber-300 cursor-pointer"
                      >
                        <UserMinus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Block User"
                        onClick={() => socket?.emit('block_user', { targetUserId: activeFriend.id })}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 cursor-pointer"
                      >
                        <ShieldBan className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {dmMessages.map((msg) => {
                      const isMe = msg.from === myProfile.id;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                        >
                          <div
                            className={`max-w-[78%] p-2.5 rounded-2xl text-sm ${
                              isMe ? 'bg-violet-600' : 'bg-slate-800'
                            }`}
                          >
                            {msg.image && (
                              <div className="relative">
                                <img
                                  src={msg.image}
                                  alt="sent"
                                  onClick={() => setZoomedImage(msg.image)}
                                  className="rounded-xl mb-1 max-h-48 object-cover cursor-zoom-in"
                                />
                                <span className="absolute bottom-2 right-2 bg-black/60 p-1 rounded-full">
                                  <ZoomIn className="w-3.5 h-3.5 text-white" />
                                </span>
                              </div>
                            )}
                            {msg.text && <div>{msg.text}</div>}
                          </div>
                          <div className="flex items-center gap-1 text-[10px] text-slate-500 mt-1 px-1">
                            <span>{msg.timestamp}</span>
                            {isMe && (
                              <span
                                className={
                                  msg.seen
                                    ? 'text-sky-400 flex items-center gap-0.5'
                                    : 'text-slate-500 flex items-center gap-0.5'
                                }
                              >
                                <CheckCheck className="w-3 h-3" />
                                {msg.seen ? 'Seen' : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    <div ref={messagesEndRef} />
                  </div>

                  {selectedImage && (
                    <div className="px-3 py-2 bg-slate-800 flex items-center justify-between">
                      <img src={selectedImage} alt="preview" className="h-12 rounded-lg" />
                      <button
                        type="button"
                        onClick={() => setSelectedImage(null)}
                        className="text-red-400"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  <form
                    onSubmit={handleSendDM}
                    className="p-3 border-t border-slate-800 flex items-center gap-2"
                  >
                    <label className="p-2 text-slate-400 hover:text-white cursor-pointer">
                      <ImageIcon className="w-5 h-5" />
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleImagePick(e, false)}
                      />
                    </label>
                    <input
                      type="text"
                      value={inputText}
                      onChange={(e) => {
                        setInputText(e.target.value);
                        socket?.emit('dm_typing', { toUserId: activeFriend.id, isTyping: true });
                        clearTimeout(dmTypingTimeoutRef.current);
                        dmTypingTimeoutRef.current = setTimeout(
                          () => socket?.emit('dm_typing', { toUserId: activeFriend.id, isTyping: false }),
                          1000
                        );
                      }}
                      placeholder="Message your friend..."
                      className="flex-1 bg-slate-800 rounded-full px-4 py-2 text-sm"
                    />
                    <button type="submit" className="p-2.5 rounded-full bg-violet-600 cursor-pointer">
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}
        </div>

        {profileSaved && (
          <div className="border-t border-slate-800 bg-slate-900 grid grid-cols-5 py-2 text-[10px]">
            {[
              { id: 'match', label: 'Match', icon: Sparkles },
              { id: 'people', label: 'People', icon: Users },
              { id: 'requests', label: 'Requests', icon: Bell, badge: requests.length },
              { id: 'chats', label: 'Chats', icon: MessageCircle, badge: totalUnread },
              { id: 'profile', label: 'Profile', icon: User },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    if (item.id === 'chats' && activeFriendRef.current) {
                      socket?.emit('mark_dm_seen', { friendId: activeFriendRef.current.id });
                    }
                  }}
                  className={`flex flex-col items-center gap-1 relative cursor-pointer ${
                    tab === item.id ? 'text-violet-400' : 'text-slate-400'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span>{item.label}</span>
                  {item.badge > 0 && (
                    <span className="absolute -top-1 right-3 bg-red-500 text-white text-[9px] w-4 h-4 rounded-full flex items-center justify-center">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {zoomedImage && (
          <div
            onClick={() => setZoomedImage(null)}
            className="fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-4"
          >
            <button
              type="button"
              onClick={() => setZoomedImage(null)}
              className="absolute top-5 right-5 p-2 rounded-full bg-slate-800 text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={zoomedImage}
              alt="Full size"
              onClick={(e) => e.stopPropagation()}
              className="max-h-[88vh] max-w-[92vw] rounded-2xl object-contain"
            />
          </div>
        )}
      </div>
    </div>
  );
}
