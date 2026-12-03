import { useRef, useState } from 'react';

// Speech recognition in the window is disabled: Rocky hears through the Node.js side (Whisper), so the
// status is fixed and the two callbacks are kept only for the existing call signature.
export default function useVoiceController(_onWakeWord, _onSpeechResult) {
  const [, setIsListening] = useState(false);
  const [sttStatus] = useState('Native Windows STT Active (Backend)');
  const [currentTranscript] = useState('');
  const synthRef = useRef(window.speechSynthesis);

  // Start the background listening loop
  const startBackgroundListening = () => {
    setIsListening(true);
  };

  const stopBackgroundListening = () => {
    setIsListening(false);
  };

  const sentenceBuffer = useRef('');

  // Streaming TTS method
  const streamSpeak = (token) => {
    if (!synthRef.current) return;
    sentenceBuffer.current += token;

    // Check for sentence completion boundaries
    if (/[.!?]\s*$/.test(sentenceBuffer.current) || sentenceBuffer.current.includes('\n')) {
      const sentenceToSpeak = sentenceBuffer.current.trim();
      sentenceBuffer.current = ''; // Reset buffer

      if (sentenceToSpeak.length > 0) {
        const utterance = new SpeechSynthesisUtterance(sentenceToSpeak);
        const voices = synthRef.current.getVoices();
        const preferredVoice = voices.find(v => v.name.includes('Mark') || v.name.includes('Google US English'));
        if (preferredVoice) utterance.voice = preferredVoice;
        utterance.rate = 1.05;
        // synthRef.current.speak(utterance); // Disabled to prevent duplicate voices with Native Backend Piper TTS
      }
    }
  };

  // TTS method (Full text)
  const speak = (text, onEnd) => {
    if (!synthRef.current) return;
    synthRef.current.cancel();
    sentenceBuffer.current = '';

    const utterance = new SpeechSynthesisUtterance(text);
    const voices = synthRef.current.getVoices();
    const preferredVoice = voices.find(v => v.name.includes('Mark') || v.name.includes('Google US English'));
    if (preferredVoice) utterance.voice = preferredVoice;
    utterance.rate = 1.05;
    if (onEnd) utterance.onend = onEnd;
    // synthRef.current.speak(utterance); // Disabled to prevent duplicate voices with Native Backend Piper TTS
  };

  return {
    startBackgroundListening,
    stopBackgroundListening,
    speak,
    streamSpeak,
    sttStatus,
    currentTranscript
  };
}
