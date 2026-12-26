# Counting whole kits and the cost of a promise

[Open the desk](https://kuma0128.github.io/kit-relay/) · [Scenario generator](outdoor.js) · [Matched totals](results.csv) · [Late arrivals](issue.csv) · [Sample board](example.json)

## What is real

[Purdue Student Activities and Organizations](https://www.purdue.edu/sao/resources/lending-locker.php) describes a first-come lending locker. From its Indianapolis list we took the counts for six kinds of gear. The virtual desk has two A-frame signs, two rolling coolers, two portable speakers, one extension cord, two pop-up soccer nets and one wagon.

The desk rules, clubs, requests, choices and times in this exercise are fictional. No campus records were used. Purdue has no role in this project. This is a test of the software under specified demand, with no estimate of how often that demand occurs on a real campus.

## Matched comparison

Run `node study/run.js` from the repository root. It checks [one importable case](example.json) and prints the plan before the CSV. Each cell has 300 seeds, numbered 1 through 300. The same seeds are reused across cells and the same board goes to each policy. The first commit fixes the generator and initial comparisons. Protection and early issuance are follow-ups motivated by the displacement result.

- Draw six, eight or ten distinct clubs from ten fixed kit types, in random order. Each request is for the whole combination of pieces.
- Offer Tuesday through Thursday from 13:30 to 16:00. Draw first choices evenly, or from a distribution with 20% on Tuesday, 60% on Wednesday and 20% on Thursday.
- Give none, half or all requests exactly one additional acceptable slot chosen from the two remaining days.
- This yields 18 cells, 5,400 simulated weeks and 43,200 requests. Each cell has equal weight in the sums. Weeks share seeds and kit types. They are not independent campus observations.

| Allocation rule | Complete kits | Additional kits over first come | Immediate handoffs |
| --- | ---: | ---: | ---: |
| First come | 33,137 | 0 | 22,500 |
| Fewest acceptable slots first | 33,734 | 597 | Unmeasured |
| Protect first-come recipients | 35,276 | 2,139 | 27,224 |
| Maximize whole kits | 36,006 | 2,869 | 28,158 |

The second rule uses a stable sort by number of acceptable times, then runs the same first-available checkout. Maximizing kits beat first come in 2,291 weeks and the sorted queue in 1,881. It displaced at least one first-come recipient in 1,184 weeks. Protecting those recipients matched the maximum in 495 of those weeks. The other 689 paid a cost in kits.

Protection improved on first come in 1,675 weeks. It displaced zero first-come recipients by construction. It **changed the time of 4,091** first-come bookings. All alternatives were listed as acceptable. A club can still say no. With no flexibility the protected plan gained zero kits across 1,800 weeks.

## What if the last ticket walks in late?

Run `node study/issue.js`. Hold out the final request in every week and issue a protected plan for the rest. Compare two ways to handle the last arrival.

| Decision | Full kits at the end | Earlier recipients losing a kit | Earlier recipients moved |
| --- | ---: | ---: | ---: |
| Restart protection for the entire queue | 35,276 | 279 | 1,888 |
| Fix the earlier protected kits and times | 34,730 | 0 | 0 |

The early plans covered 31,898 requests. Starting over would break at least one promise in **852 weeks**. Keeping every promise cost 555 kits in weeks where it hurt, and gained nine elsewhere. Those gains are possible because the two plans require different recipients. An unconstrained optimizer with all requests in hand is an upper bound. It served 1,276 more than the issued plans.

## What if a piece is late?

Each immediate handoff is one piece needed again at the next pickup. If three cameras must come back together they count as three handoffs. To stress a plan, remove **one unit for one slot** at each distinct handoff of an item between neighboring slots. Freeze earlier departures. Restore the piece for subsequent slots. Some shelves have enough spare stock to absorb a single late unit.

- For the maximum plan, 15,998 of 24,132 individual tests reduced the best achievable count. At least one test hurt in 4,793 weeks.
- For the fully issued protected plan, 18,069 of 23,354 individual tests left too little stock for the committed times. The desk calls for a spare or a conversation before a release.

The two tests ask different questions. The first permits changes to later bookings. The second fixes them. Neither provides a probability of lateness.

## A case where the count never changes

Download [example.json](https://kuma0128.github.io/kit-relay/study/example.json), then use **Board** and **Open a file**. This is seed 20261226 with eight clubs, a Wednesday peak and four flexible requests. All 40,320 arrival orders serve exactly seven. The eighth ticket misses out in 23,520 orders. The count alone hides who gets left behind.

Through eight requests the queue check tries every permutation. For larger boards it rotates each of 1,024 deterministic shuffles through every starting position. Repeats are possible. It changes the queue only. Issued bookings stay fixed.
