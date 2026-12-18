using System;
using System.IO;
using System.Speech.AudioFormat;
using System.Speech.Recognition;
using System.Globalization;

class LocalVoice {
    static int Main() {
        try {
            using (var engine = new SpeechRecognitionEngine(new CultureInfo("en-US")))
            using (var pcm = new MemoryStream()) {
                var culture = engine.RecognizerInfo.Culture;
                var targets = new Choices("weather", "environment", "map", "city map", "metro",
                    "namma metro", "metro guide", "traffic", "traffic intelligence", "planner",
                    "trip planner", "emergency", "emergency assistance", "saved places",
                    "preferences", "overview", "home", "language", "city copilot",
                    "reports", "sensor network", "simulation lab", "predictive analytics",
                    "data engineering");
                var navigate = new GrammarBuilder { Culture = culture };
                navigate.Append(new Choices("open", "show", "go to"), 0, 1);
                navigate.Append(targets);
                engine.LoadGrammar(new Grammar(navigate));
                var action = new GrammarBuilder { Culture = culture };
                action.Append(new Choices("help", "read page", "start directions", "speak directions", "next", "back"));
                engine.LoadGrammar(new Grammar(action));
                if (Array.IndexOf(Environment.GetCommandLineArgs(), "--check") >= 0) return 0;
                // Raw signed 16-bit mono samples. Never access the system microphone.
                Console.OpenStandardInput().CopyTo(pcm);
                pcm.Position = 0;
                engine.SetInputToAudioStream(pcm, new SpeechAudioFormatInfo(16000,
                    AudioBitsPerSample.Sixteen, AudioChannel.Mono));
                var result = engine.Recognize();
                if (result != null && result.Confidence >= 0.40f) Console.Write(result.Text);
                return 0;
            }
        } catch (Exception ex) {
            Console.Error.WriteLine(ex.GetType().Name);
            return 1;
        }
    }
}
