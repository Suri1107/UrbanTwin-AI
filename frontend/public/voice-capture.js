/* global AudioWorkletProcessor, registerProcessor */
// An isolated capture node. Output stays silent.
class VoiceCapture extends AudioWorkletProcessor {
  process(inputs) {
    const samples = inputs[0]?.[0];
    if (samples) this.port.postMessage(samples);
    return true;
  }
}
registerProcessor("voice-capture", VoiceCapture);
