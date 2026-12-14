# City copilot

Open [City copilot](http://127.0.0.1:5173/workspace?view=copilot) after signing in or selecting **Try a demo**. The copilot runs fixed, read-only queries against local study data. It works without an internet connection when the local web server, API and PostgreSQL are running. It has no language model, live weather or live traffic connection. The Environment and Traffic intelligence tabs handle current lookups.

## Follow a saved run

1. In Simulation lab, [save a road closure](../README.md#reproduce-the-closure).
2. Choose **Summarize my latest simulation.** The answer uses 18:00 IST by default. The source link opens the saved scenario, including hourly baseline and outcome arrays.
3. Ask **What about 09:00?** and then **Compare with the baseline**. The reply uses index 9 of both arrays from the same run. It subtracts baseline unreachable trips from scenario unreachable trips. Try **How many trips were diverted?** to see the diverted count and mean duration for routed trips.
4. After another simulation is saved, use **Reply** on an older answer to keep working with that run. Choose **New question** to clear the selection. The questions under **Explore study questions** always start an independent lookup. A specific run can also be selected by typing a question such as `Summarize simulation #12 at 6 pm` with your own run number.

A follow-up accepts one full IST hour in 24-hour or AM/PM form. It cannot move the simulation to another date. **How was this calculated?** explains the method and retains the same source. Report generation takes a new snapshot of the latest study data. It does not export the currently selected conversation branch.

## Trace other answers

| Question | Follow-up or evidence |
| --- | --- |
| Temperature in Kengeri? | Ask **And Whitefield?**, then **What was the humidity?** The original download and model hour stay fixed. Wind speed and preceding-hour precipitation are also supported. |
| What is Bengaluru’s latest available air quality? | Ask **Show PM2.5** or **Show US AQI** to keep the same model hour. |
| Which zone has the highest congestion? | Ask **What about 08:00?** The source contains the study day, hour, corridor sectors and synthetic congestion values. Average congestion within each sector and compare the means. |
| Which sensors are reporting anomalies? | The link selects the virtual sensor frame for that tick. |
| How accurate was the traffic forecast? | The link opens the versioned evaluation. Find the held-out error at `scores.test.tree.mae`. |
| How did the latest pipeline quality checks go? | The audit link identifies the run, checks and failure counts. |

Weather and air answers use the five saved study locations, subject to data availability. These are City centre, Whitefield, Yelahanka, Electronic City and Kengeri. A missing value stays unavailable at the selected hour. For a different locality use the Environment tab.

## Account boundaries

The workspace displays the latest 50 exchanges. A reply sends only question text and a positive `reply_to` turn ID. The API resolves that ID from the signed-in account’s recent history. A foreign or unavailable ID returns the same 404 response without saving an exchange. The simulation lookup independently checks ownership. A missing run cannot fall back to another run. If an older answer cannot be identified from its saved evidence, start a new question.

Stored answers include their evidence reference, study timestamp and, where supported, the run, model hour or download used for another query. Selecting **New question** changes context and leaves saved exchanges intact. Avoid putting personal information in study questions.
