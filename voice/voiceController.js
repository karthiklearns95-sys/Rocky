import SpeechToText from '#voice/stt/speechToText.js';
import TextToSpeech from '#voice/tts/textToSpeech.js';
import eventBus from '#services/eventBus.js';
import stateManager from '#services/stateManager.js';

// How long Rocky listens for a plain "yes" or "no" after asking (it includes the time Whisper needs).
const ANSWER_WINDOW_MS = 12000;

export class VoiceController {
  constructor({ stt = new SpeechToText(), tts = new TextToSpeech() } = {}) {
    this.stt = stt;
    this.tts = tts;
    this.awaitingReply = false;
    this.setupListeners();
    // STT is started explicitly via start() after the controller is ready
  }

  start() {
    this.stt.startListening();
  }

  setupListeners() {
    // Rocky is about to ask something ("Should Rocky click Delete?"): after he has spoken, listen
    // without needing the wake word, or a plain "yes" would be ignored.
    eventBus.on('AWAIT_REPLY', () => { this.awaitingReply = true; });

    // When brain is done, we must speak
    eventBus.on('RESPONSE_READY', async (response) => {
      // While Rocky talks the microphone hears him too; tell the ears so those clips are ignored.
      const listenAfter = this.awaitingReply;
      this.awaitingReply = false;
      this.stt.rockySpeaking(true);
      try { await this.tts.speak(response); }
      finally { this.stt.rockySpeaking(false); }
      if (listenAfter) this.startFollowUpWindow(ANSWER_WINDOW_MS);
    });
    
    // Kill the window instantly if a physical anomaly aborts execution
    eventBus.on('execution:abort', () => {
        if (this.isFollowUpWindowActive) {
            console.log(`[VoiceController] 🛑 Physical intervention detected. Snapping follow-up window shut.`);
            this.isFollowUpWindowActive = false;
            clearTimeout(this.followUpTimer);
            if (stateManager.getState() === 'listening') {
                stateManager.setState('idle');
            }
        }
    });
  }

  startFollowUpWindow(durationMs = 3000) {
      console.log(`[VoiceController] 🎤 Opening Intelligent Follow-Up Window (${durationMs}ms). Active listening...`);
      this.isFollowUpWindowActive = true;
      stateManager.setState('listening'); // Bypasses wake-word requirement
      
      if (this.followUpTimer) clearTimeout(this.followUpTimer);
      
      this.followUpTimer = setTimeout(() => {
          if (this.isFollowUpWindowActive) {
              console.log(`[VoiceController] 🛑 Follow-Up Window expired.`);
              this.isFollowUpWindowActive = false;
              if (stateManager.getState() === 'listening') {
                  stateManager.setState('idle');
              }
          }
      }, durationMs);
  }

  triggerListening() {
    stateManager.setState('listening');
    this.stt.startListening();
  }
}

const voiceController = new VoiceController();
export default voiceController;
