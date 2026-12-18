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
                    "data engineering", "language selection", "A I trip planner", "AI trip planner");
                var navigate = new GrammarBuilder { Culture = culture };
                navigate.Append(new Choices("open", "show", "go to"), 0, 1);
                navigate.Append(targets);
                engine.LoadGrammar(new Grammar(navigate));
                var action = new GrammarBuilder { Culture = culture };
                action.Append(new Choices("help", "read page", "start directions", "speak directions", "next", "back"));
                engine.LoadGrammar(new Grammar(action));
                var language = new GrammarBuilder { Culture = culture };
                language.Append(new Choices("change the language to", "change language to", "switch to"));
                language.Append(new Choices("Kannada", "Hindi", "English"));
                engine.LoadGrammar(new Grammar(language));
                var station = new GrammarBuilder { Culture = culture };
                station.Append(new Choices("from station", "to station"));
                station.Append(new Choices("choose station", "choose a station",
                    "Whitefield Kadugodi", "Hopefarm Channasandra", "Kadugodi Tree Park", "Pattandur Agrahara",
                    "Sri Sathya Sai Hospital", "Nallurhalli", "Kundalahalli", "Seetharampalya",
                    "Hoodi", "Garudacharpalya", "Singayyanapalya", "Krishnarajapura",
                    "Benniganahalli", "Baiyappanahalli", "Swami Vivekananda Road", "Indiranagar",
                    "Halasuru", "Trinity", "MG Road", "Cubbon Park",
                    "Vidhana Soudha", "Central College", "Majestic", "KSR Railway Station",
                    "Magadi Road", "Hosahalli", "Vijayanagara", "Attiguppe",
                    "Deepanjali Nagar", "Mysuru Road", "Pantharapalya Nayandahalli", "Rajarajeshwari Nagar",
                    "Jnanabharathi", "Pattanagere", "Kengeri Bus Terminal", "Kengeri",
                    "Challaghatta", "Madavara", "Chikkabidarakallu", "Manjunathanagara",
                    "Nagasandra", "Dasarahalli", "Jalahalli", "Peenya Industry",
                    "Peenya", "Goraguntepalya", "Yeshwanthpur", "Sandal Soap Factory",
                    "Mahalakshmi", "Rajajinagar", "Mahakavi Kuvempu Road", "Srirampura",
                    "Mantri Square Sampige Road", "Chickpete", "KR Market", "National College",
                    "Lalbagh", "South End Circle", "Jayanagar", "Rashtreeya Vidyalaya Road",
                    "Banashankari", "JP Nagar", "Yelachenahalli", "Konanakunte Cross",
                    "Doddakallasandra", "Vajarahalli", "Thalaghattapura", "Silk Institute",
                    "Ragigudda", "Jayadeva Hospital", "BTM Layout", "Central Silk Board",
                    "Bommanahalli", "Hongasandra", "Kudlu Gate", "Singasandra",
                    "Hosa Road", "Beratena Agrahara", "Electronic City", "Infosys Foundation Konappana Agrahara",
                    "Huskur Road", "Biocon Hebbagodi", "Delta Electronics Bommasandra", "Kalena Agrahara",
                    "Hulimavu", "Bilekahalli IIMB", "NS Palya JP Nagar 4th Phase", "SG Palya",
                    "Whitefield", "Jnana Bharathi", "Gyana Bharathi", "Gnanabharathi",
                    "Jana Bharathi", "Challa Ghatta", "Chalaghatta", "Challa Gatta",
                    "Nayandahalli", "Bommasandra"));
                engine.LoadGrammar(new Grammar(station));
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
