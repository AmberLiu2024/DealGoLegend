"use client";

import { Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

interface AudioTrack {
  title: string;
  url: string;
}

const STORAGE_KEY = "deal-go-legend:music";

interface StoredMusicSettings {
  volume: number;
  muted: boolean;
}

function loadSettings(): StoredMusicSettings {
  if (typeof window === "undefined") {
    return { volume: 35, muted: false };
  }
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return { volume: 35, muted: false };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StoredMusicSettings>;
    return {
      volume: typeof parsed.volume === "number" ? Math.min(100, Math.max(0, parsed.volume)) : 35,
      muted: Boolean(parsed.muted)
    };
  } catch {
    return { volume: 35, muted: false };
  }
}

export function MusicPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [tracks, setTracks] = useState<AudioTrack[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [settings, setSettings] = useState<StoredMusicSettings>(() => loadSettings());
  const [error, setError] = useState<string | null>(null);
  const currentTrack = tracks[currentIndex] ?? null;
  const effectiveVolume = useMemo(() => (settings.muted ? 0 : settings.volume) / 100, [settings]);

  useEffect(() => {
    fetch("/api/audio-tracks")
      .then((response) => response.json() as Promise<{ tracks: AudioTrack[] }>)
      .then((data) => setTracks(data.tracks))
      .catch(() => setError("音乐列表加载失败"));
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    if (audioRef.current) {
      audioRef.current.volume = effectiveVolume;
    }
  }, [effectiveVolume, settings]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    audio.volume = effectiveVolume;
    if (playing) {
      audio.play().catch(() => {
        setPlaying(false);
        setError("点击播放按钮后即可开启音乐");
      });
    }
  }, [currentTrack, effectiveVolume, playing]);

  function moveTrack(direction: 1 | -1) {
    if (tracks.length === 0) return;
    setCurrentIndex((index) => (index + direction + tracks.length) % tracks.length);
  }

  function handleEnded() {
    const audio = audioRef.current;
    if (tracks.length === 1 && audio) {
      audio.currentTime = 0;
      audio.play().catch(() => setPlaying(false));
      return;
    }
    moveTrack(1);
  }

  async function togglePlay() {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;

    setError(null);
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }

    try {
      audio.volume = effectiveVolume;
      await audio.play();
      setPlaying(true);
    } catch {
      setError("浏览器需要你点击后才能播放音乐");
    }
  }

  function toggleMute() {
    setSettings((current) => ({ ...current, muted: !current.muted }));
  }

  function updateVolume(value: string) {
    const nextVolume = Number(value);
    setSettings({ volume: nextVolume, muted: nextVolume === 0 });
  }

  if (tracks.length === 0) {
    return null;
  }

  return (
    <div className="music-player" aria-label="背景音乐控制">
      <audio
        ref={audioRef}
        src={currentTrack?.url}
        preload="metadata"
        onEnded={handleEnded}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
      />
      <div className="music-title" title={currentTrack?.title}>
        {currentTrack?.title}
      </div>
      <div className="music-controls">
        <button className="icon-btn" type="button" aria-label="上一首" onClick={() => moveTrack(-1)}>
          <SkipBack size={18} />
        </button>
        <button className="icon-btn" type="button" aria-label={playing ? "暂停音乐" : "播放音乐"} onClick={togglePlay}>
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <button className="icon-btn" type="button" aria-label="下一首" onClick={() => moveTrack(1)}>
          <SkipForward size={18} />
        </button>
        <button className="icon-btn" type="button" aria-label={settings.muted ? "取消静音" : "静音"} onClick={toggleMute}>
          {settings.muted || settings.volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
        <input
          aria-label="音乐音量"
          className="volume-slider"
          type="range"
          min="0"
          max="100"
          step="1"
          value={settings.muted ? 0 : settings.volume}
          onChange={(event) => updateVolume(event.target.value)}
        />
      </div>
      {error ? <span className="music-error">{error}</span> : null}
    </div>
  );
}
