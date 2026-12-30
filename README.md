<img src="src/frontend/assets/brand/app-192.png" alt="" width="64">

# Ulang

Ulang is a personal flashcard app for learning vocabulary on your phone or computer. Save words you come across, then review them in short daily sessions. Words you struggle with come back sooner.

## Your first study session

1. **Create a deck.** Pick a topic and a language pair. For example, you could make a *Football* deck to learn German with English translations. Ulang supports German, English, and Indonesian.
2. **Add words.** Write your own cards, import a CSV, or let AI suggest vocabulary from a passage or topic. You can edit the suggestions and choose which ones to save.
3. **Open Today** and select **Start daily session**. Ulang shows cards due for review first, then introduces new words up to your daily limit.

Try a card from the *Football* deck. What does **der Schiedsrichter** mean?

<details>
<summary>Reveal answer</summary>

**referee**

*Der Schiedsrichter pfeift das Spiel an.*<br>
The referee starts the match.

</details>

Rate your recall with **Again**, **Hard**, **Good**, or **Easy**. If you choose **Again**, the card is due in 10 minutes. If you choose **Easy** on a new card, it comes back in four days. This is called **spaced repetition**.

## Practice between reviews

**Study** updates your review schedule. **Practice** lets you work on a skill as often as you like without changing when your cards are due.

For example, if you remember that *Schiedsrichter* means *referee* but keep forgetting the article, try **Artikel Trainer** to practice choosing *der*, *die*, or *das*. You can also listen to a sentence and type what you hear in **Dictation**, or say it aloud and play back your own recording in **Shadowing**.

## Track your progress

**Today** shows what's due and what's coming up over the next week. **Insights** shows how often you studied and how you rated your cards over the past seven days.

## How it's built

Ulang uses vanilla JavaScript, Cloudflare Workers, and D1. Optional AI card generation uses the OpenAI API. Pronunciation uses voices available on your device.

[Setup, deployment, and feature guide](docs/guide.md)
