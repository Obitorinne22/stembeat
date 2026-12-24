import AVFoundation
import ExpoModulesCore

/// Студия: the audio session for recording a voice over the beat.
///
/// expo-audio's recording mode (playAndRecord) always adds `.allowBluetoothHFP`. With AirPods or any
/// Bluetooth headphones that moves the microphone to the headphones' hands-free profile: 16 kHz
/// "phone call" sound for the voice, and the beat in the ears drops to mono call quality too. The
/// iPhone's Voice Memos records from the phone's own microphone and keeps the headphones in hi-fi
/// (A2DP). This does the same: Bluetooth only as an output, the microphone is the built-in one (or a
/// wired / USB microphone when one is plugged in), 48 kHz, no voice processing ("default" mode).
public class VoiceSessionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VoiceSession")

    /// Sets the session for recording. Returns what was set, for «Проверка» and the studio hint.
    AsyncFunction("configureForRecording") { () -> [String: Any] in
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP])
      try? session.setPreferredSampleRate(48_000)
      try session.setActive(true)
      try? session.setPreferredInput(Self.bestInput(session))
      return Self.describe(session)
    }

    /// The current route without changing anything.
    Function("route") { () -> [String: Any] in
      Self.describe(AVAudioSession.sharedInstance())
    }
  }

  /// A wired or USB microphone when there is one (a better microphone than the phone's), otherwise
  /// the phone's own. Never a Bluetooth (hands-free) microphone.
  private static func bestInput(_ session: AVAudioSession) -> AVAudioSessionPortDescription? {
    let inputs = session.availableInputs ?? []
    if let wired = inputs.first(where: { $0.portType == .usbAudio || $0.portType == .headsetMic || $0.portType == .lineIn }) {
      return wired
    }
    return inputs.first(where: { $0.portType == .builtInMic })
  }

  private static func describe(_ session: AVAudioSession) -> [String: Any] {
    let route = session.currentRoute
    let output = route.outputs.first
    let input = route.inputs.first
    let speaker = output.map { $0.portType == .builtInSpeaker || $0.portType == .builtInReceiver } ?? true
    return [
      "input": input?.portName ?? "",
      "inputType": input?.portType.rawValue ?? "",
      "output": output?.portName ?? "",
      "outputType": output?.portType.rawValue ?? "",
      "onSpeaker": speaker,
      "sampleRate": session.sampleRate,
      "inputLatency": session.inputLatency,
      "outputLatency": session.outputLatency,
      "mode": session.mode.rawValue,
    ]
  }
}
