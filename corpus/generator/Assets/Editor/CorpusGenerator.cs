using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;
using UnityEngine;
using Yontalane.Dialog;

/// <summary>
/// Runs every script in the corpus through Dialog's own parser and writes what it produced.
/// Run it with "npm run corpus"; see corpus/README.md.
/// </summary>
public static class CorpusGenerator
{
    /// <summary>
    /// One expected file: the parsed script, and what the parsed data alone can't show.
    /// </summary>
    [Serializable]
    private class Expected
    {
        public DialogData data;
        public RandomSelection[] randomSelections;
        public Warning[] warnings;
    }

    /// <summary>
    /// A query whose starting response Dialog picks at random, by its place in the data's arrays.
    /// </summary>
    [Serializable]
    private class RandomSelection
    {
        public int node;
        public int line;
    }

    [Serializable]
    private class Warning
    {
        public int line;
        public string reason;
    }

    // Enough that a random selection can't come out the same every time.
    private const int Seeds = 64;

    private static readonly Regex s_warning = new("^Dialog script \".*\", line (\\d+): (.*)\\. The line is ignored\\.$");

    private static Func<TextAsset, string, DialogData> s_convert;

    public static void Generate()
    {
        // Dialog's parser compares text by the current culture, so the machine's language could change the results.
        CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;

        // The parser is internal to Dialog.
        MethodInfo convert = typeof(DialogData).Assembly
            .GetType("Yontalane.Dialog.TextDataConverter", true)
            .GetMethod("Convert", BindingFlags.Static | BindingFlags.NonPublic);
        s_convert = (Func<TextAsset, string, DialogData>)convert.CreateDelegate(typeof(Func<TextAsset, string, DialogData>));

        string[] args = Environment.GetCommandLineArgs();
        string corpus = args[Array.IndexOf(args, "-corpus") + 1];
        string expected = Path.Combine(corpus, "expected");

        Dictionary<string, string> results = new();
        foreach (string script in Directory.GetFiles(Path.Combine(corpus, "scripts"), "*.txt"))
        {
            string name = Path.GetFileNameWithoutExtension(script);
            results.Add(Path.Combine(expected, name + ".json"), Convert(name, File.ReadAllBytes(script)));
        }

        Directory.CreateDirectory(expected);
        foreach (string stale in Directory.GetFiles(expected, "*.json").Where(file => !results.ContainsKey(file)))
        {
            File.Delete(stale);
        }
        foreach (KeyValuePair<string, string> result in results)
        {
            File.WriteAllText(result.Key, result.Value + "\n");
        }

        string version = UnityEditor.PackageManager.PackageInfo.FindForAssembly(typeof(DialogData).Assembly).version;
        Debug.Log($"Corpus: {results.Count} scripts converted with Dialog {version}.");
    }

    private static string Convert(string name, byte[] script)
    {
        List<string> messages = new();
        void OnLog(string message, string stackTrace, LogType type) => messages.Add(message);

        DialogData data;
        Application.logMessageReceived += OnLog;
        try
        {
            data = ConvertOnce(name, script, 0);
        }
        finally
        {
            Application.logMessageReceived -= OnLog;
        }

        bool logging = Debug.unityLogger.logEnabled;
        Debug.unityLogger.logEnabled = false;
        DialogData[] reruns = Enumerable.Range(1, Seeds - 1).Select(seed => ConvertOnce(name, script, seed)).ToArray();
        Debug.unityLogger.logEnabled = logging;

        List<RandomSelection> randomSelections = new();
        for (int node = 0; node < data.nodes.Length; node++)
        {
            for (int line = 0; line < data.nodes[node].lines.Length; line++)
            {
                QueryData query = data.nodes[node].lines[line].query;
                if (reruns.Any(rerun => rerun.nodes[node].lines[line].query.initialSelection != query.initialSelection))
                {
                    query.initialSelection = 0;
                    randomSelections.Add(new() { node = node, line = line });
                }
            }
        }

        return JsonUtility.ToJson(new Expected
        {
            data = data,
            randomSelections = randomSelections.ToArray(),
            warnings = messages.Select(message => ParseWarning(name, message)).ToArray(),
        }, true);
    }

    private static Warning ParseWarning(string name, string message)
    {
        Match match = s_warning.Match(message);
        if (!match.Success)
        {
            throw new InvalidDataException($"{name}: Dialog logged something other than a dropped line: {message}");
        }
        return new() { line = int.Parse(match.Groups[1].Value), reason = match.Groups[2].Value };
    }

    private static DialogData ConvertOnce(string name, byte[] script, int seed)
    {
        UnityEngine.Random.InitState(seed);
        // Dialog caches by asset, so each run needs its own. Made from bytes, Unity decodes it as it does an imported file.
        return s_convert(new TextAsset(new ReadOnlySpan<byte>(script)) { name = name }, string.Empty);
    }
}
