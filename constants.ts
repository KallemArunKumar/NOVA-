
import { VoiceSettings } from './types';

export const APP_NAME = "Nova Assistant";
export const GEMINI_MODEL = "gemini-2.5-flash-native-audio-preview-12-2025";
export const SAMPLE_RATE_IN = 16000;
export const SAMPLE_RATE_OUT = 24000;

export const DEFAULT_SETTINGS: VoiceSettings = {
  voiceName: 'Zephyr',
  language: 'en-US'
};

export const MOCK_OTP = "123456";

export const VOICE_OPTIONS = [
  { id: 'Puck', name: 'Puck (Youthful)' },
  { id: 'Charon', name: 'Charon (Deep)' },
  { id: 'Kore', name: 'Kore (Calm)' },
  { id: 'Fenrir', name: 'Fenrir (Serious)' },
  { id: 'Zephyr', name: 'Zephyr (Friendly)' }
];
