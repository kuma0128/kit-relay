# Kit Relay

[Open the desk](https://kuma0128.github.io/kit-relay/) · [Example lending sheet and pickup slip](study/paper.pdf) · [Reproduce the simulation](study/README.md)

Five clubs ask for gear. The camera goes to a photo walk, so the student paper cannot cover Friday’s debate. The photographers could also go on Thursday.

Kit Relay finds those openings for a student equipment desk. A club gets its entire kit in one time slot or sees which pieces are missing. The person behind the desk decides when to turn a proposed plan into a reservation.

![The same camera serves the photo walk on Thursday and the student paper on Friday](study/desk.jpg)

## Try it in a minute

1. **Does arrival order matter?** tests all 120 orders in the example. The paper misses out in 75. Close the window and choose **Relay the kits** to go from three complete kits to five.
2. On the Thursday shelf choose **It’s not back** for the camera. One late return costs the paper its kit. A spare on Friday would cover the gap. The test leaves the board alone.
3. **A late request walks in** adds a sixth ticket. On that ticket, say **Yes, add it** to the Friday camera only if a spare is available. All six fit. Check the two earlier slips flagged for changes.
4. Under **Board**, choose **Try a trade-off**. First come serves two clubs. The relay serves four by displacing student radio. **Protect first-come tickets** shows a way to serve three and keep both original recipients. Confirm the time change with ticket 02, then **Issue protected plan** and **Issue tickets**.
5. Click **A sixth club asks for Thursday**. Restarting the queue would take the camera away from ticket 05. Its issued booking holds, even after a reload.

## Use your own gear

Choose **Board** and **Start our own board**. Enter up to six separate, non-overlapping slots in chronological order. Pickup and return times are labels, so allow time for setup, travel and checks. Add up to 12 kinds of gear. A borrowed piece lasts for one slot only.

Add up to 12 events in arrival order. Pick each club’s acceptable times in preference order. Use group names and leave out personal information. The input checks catch common contact details but cannot recognize people’s names.

- Both allocation methods reserve issued tickets before solving anything else. **Issue this plan** fixes the time and whole kit for every newly served club in the plan on screen. To release a single booking, select its event name and confirm. Collect its old slip first.
- **Print** provides a desk sheet and club slips. Unissued bookings are marked **Draft**. Print a fresh set when you issue. The relay flags changed slips within the current editing session, including changes to handoffs. Print history is unknown, so compare the latest plan with your paper copy.
- The last board lives in this browser if storage is available. Files in JSON format carry reservations to a different computer. Use one desk at a time. Open tabs can update one another and concurrent edits have no conflict resolution. Undo is local to a tab. **Erase from this browser** removes the saved board, including any reservations in it. Export a copy first if needed.
- The hosted app caches its files after the initial load. Once installation finishes you can reopen it offline. Close all open copies to pick up a new release. The app sends no board data to a server.

## Why the plan is exact

[`solver.js`](src/solver.js) tries every subset of tickets that fits a slot. After each slot, the table stores the cheapest way to serve each set of clubs so far. A group in the next slot may only join a disjoint set. Future options depend on that set alone because all gear returns between slots. Combining two ways to reach the same set can therefore keep just the cheaper one.

The final choice maximizes whole kits, then minimizes clubs moved off their first choice, then total steps down preference lists. If still tied, earlier tickets get the better outcome at the first difference. Waiting ranks last for this tie-break. The three cost terms are packed into exact integers with room between priorities. At the limit of 12 events and six slots there are at most 6 × 3¹² group combinations per solve.

The protected plan requires every first-come recipient in the final set, allowing times to change. Issuing a booking also restricts the ticket to the agreed slot. A validator checks the issued subset against stock before the solver runs. If a late return leaves too little for those commitments, the desk identifies the affected tickets and stops.

[`explain.js`](src/explain.js) forces a waiting ticket into a new solve to explain the trade. It also tests extra gear or one extra acceptable time. These are suggestions to check with people. It does not assume the stock exists. Required handoffs count pieces that must return for the very next slot, assuming slot-specific loans go out first.

## What the comparison found

In 5,400 fictional weeks, protecting the people served by first come added **2,139 whole kits** and **4,724 immediate handoffs**. The benefit vanished when no club could change times. Issuing early also limited what later applicants could get. See [the matched comparisons, limitations and raw counts](study/README.md).

There has been no campus pilot. A useful first trial would run alongside one equipment desk, comparing completed pickups, refused time changes and late returns without altering actual bookings.

## Run and verify

Use Node 20 or newer. There are no packages to install.

```sh
node serve.js
node --test
node study/run.js
node study/issue.js
```

Open [the local desk](http://127.0.0.1:4173/) while the server is running. The test suite compares the solver with independent exhaustive assignment, including boards with mandatory reservations. It also checks the arrival test, shortage explanations, borrowing, late returns, import, undo, printing and offline cache behavior.

## Credits

Taisei Ito (aeoux5), solo entry in the College / University Division of Cosmo Hacks 2026. The project was built for this event. OpenAI Codex and Claude Opus 5.6 assisted with design, programming, adversarial review, tests and documentation. An AI review found a specific sixth request that broke a provisional promise. It became the regression case for issuing tickets. The demo uses synthetic English narration. No AI service is needed to run Kit Relay.

[MIT license](LICENSE)
