(function exposeLocalModel(root, factory) {
  const model = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = model;
  } else {
    root.NovaLocalModel = model;
  }
}(typeof globalThis !== "undefined" ? globalThis : this, function createLocalModelLibrary() {
  const stopWords = new Set([
    "aber", "auch", "auf", "aus", "bei", "das", "dass", "dem", "den", "der", "des", "die", "ein",
    "eine", "einer", "eines", "für", "ich", "im", "in", "ist", "mit", "oder", "sie", "und", "wie",
    "was", "wer", "wird", "zu", "kann", "kannst", "konnen", "mochte", "mochtest", "bitte",
    "erstelle", "erstellen", "schreibe", "schreiben", "definiere", "definieren", "mache", "machen",
    "nutze", "nutzen", "verwende", "verwenden", "benutze", "benutzen", "zeige", "zeigen",
    "fur",
    "the", "a", "an", "and", "are", "for", "how", "i", "in", "is", "it", "of", "on", "or",
    "the", "to", "what", "with",
  ]);
  const wordAliases = new Map([
    ["js", "javascript"],
    ["py", "python"],
    ["arrays", "array"],
    ["liste", "array"],
    ["listen", "array"],
    ["list", "array"],
    ["lists", "array"],
    ["funktion", "function"],
    ["funktionen", "function"],
    ["functions", "function"],
    ["filtere", "filter"],
    ["filtern", "filter"],
    ["filtered", "filter"],
    ["filtering", "filter"],
    ["schleife", "loop"],
    ["schleifen", "loop"],
    ["loops", "loop"],
    ["fehler", "error"],
    ["errors", "error"],
    ["exception", "error"],
    ["exceptions", "error"],
    ["typeerror", "error"],
    ["typeerrors", "error"],
    ["bug", "error"],
    ["bugs", "error"],
    ["asynchron", "async"],
    ["asynchrone", "async"],
    ["asynchronous", "async"],
    ["mobile", "responsive"],
    ["mobil", "responsive"],
    ["handy", "responsive"],
  ]);
  const MINIMUM_SCORE = 0.18;
  const MINIMUM_TOPIC_MARGIN = 0.035;

  function getWords(text) {
    const normalized = String(text)
      .toLowerCase()
      .replace(/ä/g, "a")
      .replace(/ö/g, "o")
      .replace(/ü/g, "u")
      .replace(/ß/g, "ss");
    return (normalized.match(/[a-z0-9_+#.-]+/g) || [])
      .filter((word) => word.length > 1 && !stopWords.has(word))
      .map((word) => wordAliases.get(word) || word);
  }

  function getFeatures(text) {
    const words = getWords(text);
    const features = words.slice();
    for (let index = 0; index < words.length - 1; index += 1) {
      features.push(`${words[index]}_${words[index + 1]}`);
    }
    return features;
  }

  function train(examples) {
    if (!Array.isArray(examples) || examples.length === 0) {
      throw new Error("Nova braucht mindestens ein Trainingsbeispiel.");
    }
    const documents = [];
    for (const example of examples) {
      if (
        !example ||
        typeof example.id !== "string" ||
        !Array.isArray(example.questions) ||
        example.questions.length === 0 ||
        typeof example.answer !== "string" ||
        !example.answer.trim() ||
        typeof example.shortAnswer !== "string" ||
        !example.shortAnswer.trim()
      ) {
        throw new Error("Ein Trainingsbeispiel in training-data.js ist ungültig.");
      }
      for (const question of example.questions) {
        if (typeof question !== "string" || !question.trim()) {
          throw new Error(`Eine Trainingsfrage in „${example.id}“ ist ungültig.`);
        }
        documents.push({ id: example.id, question, example, features: getFeatures(question) });
      }
    }

    const documentFrequency = new Map();
    for (const document of documents) {
      for (const feature of new Set(document.features)) {
        documentFrequency.set(feature, (documentFrequency.get(feature) || 0) + 1);
      }
    }
    const idf = new Map();
    for (const [feature, frequency] of documentFrequency) {
      idf.set(feature, 1 + Math.log((documents.length + 1) / (frequency + 1)));
    }

    function vectorize(features) {
      const counts = new Map();
      for (const feature of features) {
        if (idf.has(feature)) counts.set(feature, (counts.get(feature) || 0) + 1);
      }
      const vector = new Map();
      let magnitude = 0;
      for (const [feature, count] of counts) {
        const weight = (1 + Math.log(count)) * idf.get(feature);
        vector.set(feature, weight);
        magnitude += weight * weight;
      }
      magnitude = Math.sqrt(magnitude);
      if (magnitude > 0) {
        for (const [feature, weight] of vector) vector.set(feature, weight / magnitude);
      }
      return vector;
    }

    const trainedDocuments = documents.map((document) => ({
      ...document,
      vector: vectorize(document.features),
    }));

    function answer(question, preferences) {
      const queryWords = getWords(question);
      const queryVector = vectorize(getFeatures(question));
      const bestByTopic = new Map();
      for (const document of trainedDocuments) {
        let score = 0;
        for (const [feature, weight] of queryVector) {
          score += weight * (document.vector.get(feature) || 0);
        }
        if (score === 0) continue;
        const current = bestByTopic.get(document.id);
        if (!current || score > current.score) {
          bestByTopic.set(document.id, { document, score });
        }
      }
      const rankedTopics = [...bestByTopic.values()].sort((first, second) => second.score - first.score);
      const best = rankedTopics[0];
      const secondBest = rankedTopics[1];
      const bestScore = best ? best.score : 0;
      const matchedTermCount = new Set(queryWords.filter((word) => idf.has(word))).size;
      const needsContext = matchedTermCount > 0 && matchedTermCount < 2;
      const isAmbiguous = secondBest && bestScore - secondBest.score < MINIMUM_TOPIC_MARGIN;
      if (
        needsContext ||
        !best ||
        bestScore < MINIMUM_SCORE ||
        isAmbiguous
      ) {
        return {
          answer: needsContext || isAmbiguous
            ? "Deine Frage ist noch zu allgemein oder passt zu mehreren Themen. Nenne bitte die Programmiersprache oder ergänze ein konkretes Stichwort. Mein lokales Modell wählt nur aus eigenen Trainingsbeispielen."
            : "Dazu habe ich noch kein passendes Beispiel im Grundmodell. Es kennt einige Grundlagen zu JavaScript, Python, HTML/CSS, SQL, Node.js und Git. Eigene Frage-Antwort-Beispiele kannst du über das Zahnrad unter „Nova selbst trainieren“ hinzufügen; sie bleiben in deinem Browser.",
          confidence: needsContext || isAmbiguous ? 0 : bestScore,
          topic: null,
          canTrain: !needsContext && !isAmbiguous && (!best || bestScore < MINIMUM_SCORE),
        };
      }

      const detail = preferences && preferences.detail;
      const tone = preferences && preferences.tone;
      let response = detail === "concise" ? best.document.example.shortAnswer : best.document.example.answer;
      if (tone === "friendly") response = `Gern! ${response}`;
      return { answer: response, confidence: bestScore, topic: best.document.id, canTrain: false };
    }

    return {
      answer,
      trainingExamples: examples.length,
      trainedQuestions: documents.length,
    };
  }

  return { train };
}));
