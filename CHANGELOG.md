## 5.3.0 (2027-01-02)

* Find only the raw data of results that nobody has checked ([1bde26f](https://github.com/deforay/intelis-interfacing/commit/1bde26f))
* Keep the warning about dates until a real result is saved, and ask before it stops ([6d8bb5c](https://github.com/deforay/intelis-interfacing/commit/6d8bb5c))
* Stop the warning about dates only for the results that were counted ([9d10427](https://github.com/deforay/intelis-interfacing/commit/9d10427))
* Warn about results that are dates, and show that a sample arrived again ([5ad91ef](https://github.com/deforay/intelis-interfacing/commit/5ad91ef))

## <small>5.2.1 (2027-01-02)</small>

* Open the controls themselves from the search message, and test their period ([bcdf076](https://github.com/deforay/intelis-interfacing/commit/bcdf076))
* Show tests first on the Results page, and count controls on the Dashboard ([2157955](https://github.com/deforay/intelis-interfacing/commit/2157955))
* Test that the search message opens the controls ([cb88028](https://github.com/deforay/intelis-interfacing/commit/cb88028))

## 5.2.0 (2027-01-02)

* Mark the controls of instruments, and keep them apart from patient results (#131) ([ae2333d](https://github.com/deforay/intelis-interfacing/commit/ae2333d)), closes [#131](https://github.com/deforay/intelis-interfacing/issues/131)
* Report once a day that the tool runs, which results are stuck, and a full disk (#130) ([0098c1e](https://github.com/deforay/intelis-interfacing/commit/0098c1e)), closes [#130](https://github.com/deforay/intelis-interfacing/issues/130)

## 5.1.0 (2027-01-01)

* Keep a result refused when InteLIS answers to try it later ([f3bbb78](https://github.com/deforay/intelis-interfacing/commit/f3bbb78))
* Make results over the InteLIS API as safe as over MySQL (#128) ([006cbe6](https://github.com/deforay/intelis-interfacing/commit/006cbe6)), closes [#128](https://github.com/deforay/intelis-interfacing/issues/128)

## <small>5.0.5 (2026-12-31)</small>

* Answer only ORU and OUL messages with their own event ([3b0de8f](https://github.com/deforay/intelis-interfacing/commit/3b0de8f))
* Report HL7 results without a sample ID and answer with their own event ([97dc4a3](https://github.com/deforay/intelis-interfacing/commit/97dc4a3))
* Test that an OUL message is answered with its own event ([6390f5d](https://github.com/deforay/intelis-interfacing/commit/6390f5d))

## <small>5.0.4 (2026-12-31)</small>

* Back off when the receiver disconnects during split delivery and verify recovery ([8370d49](https://github.com/deforay/intelis-interfacing/commit/8370d49))
* Continue past individual HTTP refusals and verify delivery after reconnection ([d13f821](https://github.com/deforay/intelis-interfacing/commit/d13f821))
* Count buffered ASTM records before restarting and defer individually refused webhook rows ([d583430](https://github.com/deforay/intelis-interfacing/commit/d583430))
* Discard unfinished HL7 blocks and checksum frames when the instrument socket closes ([230c60d](https://github.com/deforay/intelis-interfacing/commit/230c60d))
* Give a failed later request a turn before retrying refused results ([86a9b12](https://github.com/deforay/intelis-interfacing/commit/86a9b12))
* Keep refused rows from delaying new arrivals and omit superseded units on rereading ([d95a588](https://github.com/deforay/intelis-interfacing/commit/d95a588))
* Keep the webhook retry position across rate limits ([753d1f9](https://github.com/deforay/intelis-interfacing/commit/753d1f9))
* Restore results across unit changes and distinguish pending work from failed delivery ([bcf8152](https://github.com/deforay/intelis-interfacing/commit/bcf8152))
* Restore the latest result per unit and keep delivery moving during continuous intake ([a86eb71](https://github.com/deforay/intelis-interfacing/commit/a86eb71))
* Resume an interrupted split without spending the next request on a rejected batch ([694a739](https://github.com/deforay/intelis-interfacing/commit/694a739))
* Retry earlier deferred results after a separate HTTP refusal ([a6ddae6](https://github.com/deforay/intelis-interfacing/commit/a6ddae6))
* Test that a persistent individual 503 gives later rows a turn ([ee3168a](https://github.com/deforay/intelis-interfacing/commit/ee3168a))
* Try the next webhook row after an individual error and test deferred arrivals and restored copies ([37f2830](https://github.com/deforay/intelis-interfacing/commit/37f2830))

## <small>5.0.3 (2026-12-31)</small>

* Always give the LIS the latest result of a sample last, and release 5.0.3 (#124) ([acd7510](https://github.com/deforay/intelis-interfacing/commit/acd7510)), closes [#124](https://github.com/deforay/intelis-interfacing/issues/124)
* Answer instruments during reprocessing, and show Raw Data and sign-in in the new design (#123) ([a05d6b9](https://github.com/deforay/intelis-interfacing/commit/a05d6b9)), closes [#123](https://github.com/deforay/intelis-interfacing/issues/123)
* Do not ask to enter 127.0.0.1 on an instrument (#122) ([51d233b](https://github.com/deforay/intelis-interfacing/commit/51d233b)), closes [#122](https://github.com/deforay/intelis-interfacing/issues/122)
* Do not guess which result is the latest one, and store its copies together (#125) ([92623af](https://github.com/deforay/intelis-interfacing/commit/92623af)), closes [#125](https://github.com/deforay/intelis-interfacing/issues/125)
* Record three guide videos again with the new Settings pages (#121) ([901c1da](https://github.com/deforay/intelis-interfacing/commit/901c1da)), closes [#121](https://github.com/deforay/intelis-interfacing/issues/121)

## <small>5.0.2 (2026-12-30)</small>

* Restart an instrument once after its settings change ([cd6302d](https://github.com/deforay/intelis-interfacing/commit/cd6302d))
* Show the new sync state after Re-sync Selected ([d6db0b0](https://github.com/deforay/intelis-interfacing/commit/d6db0b0))
* Write 1 second in the log, not 1 seconds ([58e181f](https://github.com/deforay/intelis-interfacing/commit/58e181f))
* Write the user guide in plain language, with six videos (#118) ([993adb4](https://github.com/deforay/intelis-interfacing/commit/993adb4)), closes [#118](https://github.com/deforay/intelis-interfacing/issues/118)

## <small>5.0.1 (2026-12-30)</small>

* Give each sample of an HL7 list only its own data (#116) ([9f9a59f](https://github.com/deforay/intelis-interfacing/commit/9f9a59f)), closes [#116](https://github.com/deforay/intelis-interfacing/issues/116)
* Release 5.0.1 (#117) ([74142dc](https://github.com/deforay/intelis-interfacing/commit/74142dc)), closes [#117](https://github.com/deforay/intelis-interfacing/issues/117)

## 5.0.0 (2026-12-30)

* Answer the user when a new try to connect fails ([6f34ddc](https://github.com/deforay/intelis-interfacing/commit/6f34ddc))
* Block other pages and foreign scripts in the window (#104) ([40536c8](https://github.com/deforay/intelis-interfacing/commit/40536c8)), closes [#104](https://github.com/deforay/intelis-interfacing/issues/104)
* Bring the guide in line with the new pages ([7687cec](https://github.com/deforay/intelis-interfacing/commit/7687cec))
* Check the packages inside the installer for known problems ([f603702](https://github.com/deforay/intelis-interfacing/commit/f603702))
* Close a waiting port when its instrument is removed ([d7fba45](https://github.com/deforay/intelis-interfacing/commit/d7fba45))
* Close the notice about settings that are not saved when it is pressed ([0eb353a](https://github.com/deforay/intelis-interfacing/commit/0eb353a))
* Close two gaps in syncing with MySQL ([802efb2](https://github.com/deforay/intelis-interfacing/commit/802efb2))
* Connect the instruments again when the settings cannot be saved ([c191aea](https://github.com/deforay/intelis-interfacing/commit/c191aea))
* Copy result statuses from MySQL 8, each to its own result ([73c89df](https://github.com/deforay/intelis-interfacing/commit/73c89df))
* Count failed runs as the instrument sent them, and only inside the chosen period ([4892174](https://github.com/deforay/intelis-interfacing/commit/4892174))
* Do not count the time of a run as a result, and load again after a partial save ([8fc6bc2](https://github.com/deforay/intelis-interfacing/commit/8fc6bc2))
* Do not draw the pages while the window is minimized ([8e4059e](https://github.com/deforay/intelis-interfacing/commit/8e4059e))
* Do not let new results keep the refused ones waiting ([4177475](https://github.com/deforay/intelis-interfacing/commit/4177475))
* Do not let one result hold back the others on their way to the LIS ([688cfad](https://github.com/deforay/intelis-interfacing/commit/688cfad))
* Do not offer Undo for a removed instrument once Settings are saved ([ba370f9](https://github.com/deforay/intelis-interfacing/commit/ba370f9))
* Do not store a wrong result from unusual HL7 and ASTM messages ([fcdf5e9](https://github.com/deforay/intelis-interfacing/commit/fcdf5e9))
* Draw only the latest lines of a live log ([157eaf5](https://github.com/deforay/intelis-interfacing/commit/157eaf5))
* End a new try also when the clock of the computer changes ([5cd1f20](https://github.com/deforay/intelis-interfacing/commit/5cd1f20))
* Find the newest result on the Dashboard with a comparison ([2e5a6f9](https://github.com/deforay/intelis-interfacing/commit/2e5a6f9))
* Give the icon font a fallback ([22a8f78](https://github.com/deforay/intelis-interfacing/commit/22a8f78))
* Keep saying that a log is cleared after another page was open ([7869bec](https://github.com/deforay/intelis-interfacing/commit/7869bec))
* Keep settings and passwords in the main process (#107) ([2681e95](https://github.com/deforay/intelis-interfacing/commit/2681e95)), closes [#107](https://github.com/deforay/intelis-interfacing/issues/107)
* Keep the instrument filter complete while it is in use ([9d54bb6](https://github.com/deforay/intelis-interfacing/commit/9d54bb6))
* Leave sending a result again as it was ([de9618e](https://github.com/deforay/intelis-interfacing/commit/de9618e))
* Load the raw text of a result only when it is opened (#102) ([ae0557f](https://github.com/deforay/intelis-interfacing/commit/ae0557f)), closes [#102](https://github.com/deforay/intelis-interfacing/issues/102)
* Make the advice of the Dashboard work in every laboratory ([565240b](https://github.com/deforay/intelis-interfacing/commit/565240b))
* Never use the settings of an instrument with a similar name ([aef1b74](https://github.com/deforay/intelis-interfacing/commit/aef1b74))
* Open the results that need attention from the Dashboard ([099b1d6](https://github.com/deforay/intelis-interfacing/commit/099b1d6))
* Read accented ASTM text, and never take the time of a run as a test name ([7be2378](https://github.com/deforay/intelis-interfacing/commit/7be2378))
* Read ASTM frame ends without control characters in patterns ([dd48a48](https://github.com/deforay/intelis-interfacing/commit/dd48a48))
* Release 5.0.0 (#115) ([a2b76c9](https://github.com/deforay/intelis-interfacing/commit/a2b76c9)), closes [#115](https://github.com/deforay/intelis-interfacing/issues/115)
* Reset the refused results in one place, after each run ([0e745e5](https://github.com/deforay/intelis-interfacing/commit/0e745e5))
* Save a message with a very large number of results ([44483f8](https://github.com/deforay/intelis-interfacing/commit/44483f8))
* Save an ASTM message before its last frame is acknowledged ([c0d33c8](https://github.com/deforay/intelis-interfacing/commit/c0d33c8))
* Save an HL7 result before telling the instrument it is received (#105) ([6d14ba6](https://github.com/deforay/intelis-interfacing/commit/6d14ba6)), closes [#105](https://github.com/deforay/intelis-interfacing/issues/105)
* Say in an empty log why no line shows ([351db2b](https://github.com/deforay/intelis-interfacing/commit/351db2b))
* Say in one line what is wrong with a connection and what to do ([cf1fcb0](https://github.com/deforay/intelis-interfacing/commit/cf1fcb0))
* Send all values of a sample and test again together ([d0e3fbc](https://github.com/deforay/intelis-interfacing/commit/d0e3fbc))
* Send only the selected result again when there is no MySQL ([7f4905d](https://github.com/deforay/intelis-interfacing/commit/7f4905d))
* Show adding an instrument in the settings guide (#100) ([74e9d8f](https://github.com/deforay/intelis-interfacing/commit/74e9d8f)), closes [#100](https://github.com/deforay/intelis-interfacing/issues/100)
* Show on the Dashboard what needs attention and how many results arrive ([986fa6c](https://github.com/deforay/intelis-interfacing/commit/986fa6c))
* Show one status box for each connection, and a shorter instrument form ([90f6958](https://github.com/deforay/intelis-interfacing/commit/90f6958))
* Show settings and the dashboard without boxes, in plain words ([98744ab](https://github.com/deforay/intelis-interfacing/commit/98744ab))
* Show the live log first and give results their own page ([b11df2f](https://github.com/deforay/intelis-interfacing/commit/b11df2f))
* Show the message of an empty log in the middle, with a larger icon ([1f59b0b](https://github.com/deforay/intelis-interfacing/commit/1f59b0b))
* Start each queue again from the beginning, and say when a result cannot be marked ([fcfbc71](https://github.com/deforay/intelis-interfacing/commit/fcfbc71))
* Stop after three refusals also for very large results ([0950090](https://github.com/deforay/intelis-interfacing/commit/0950090))
* Stop waiting for the disk while results arrive (#103) ([efb4ada](https://github.com/deforay/intelis-interfacing/commit/efb4ada)), closes [#103](https://github.com/deforay/intelis-interfacing/issues/103)
* Store no result when a short HL7 list does not say whose it is ([29af8a3](https://github.com/deforay/intelis-interfacing/commit/29af8a3))
* Test a new try while the clock of the computer is set back ([c485346](https://github.com/deforay/intelis-interfacing/commit/c485346))
* Try refused results again although new refused ones come in ([779f5a4](https://github.com/deforay/intelis-interfacing/commit/779f5a4))
* Update Angular and the development packages ([901866c](https://github.com/deforay/intelis-interfacing/commit/901866c))
* Update the libraries that laboratories run ([a8cd5c7](https://github.com/deforay/intelis-interfacing/commit/a8cd5c7))
* Use a changed instrument name at once, and connect again after an early error ([ffea30a](https://github.com/deforay/intelis-interfacing/commit/ffea30a))
* Use clearer icons for starting, connected and not connected ([6711f9e](https://github.com/deforay/intelis-interfacing/commit/6711f9e))

## <small>4.8.5 (2026-10-28)</small>

* Ask for a restart when a new version is installed under the running one ([9beb4c2](https://github.com/deforay/intelis-interfacing/commit/9beb4c2))
* Fix console, dashboard and settings behaviour found in a language review ([e73c515](https://github.com/deforay/intelis-interfacing/commit/e73c515))
* Release 4.8.5 (#99) ([9b894b7](https://github.com/deforay/intelis-interfacing/commit/9b894b7)), closes [#99](https://github.com/deforay/intelis-interfacing/issues/99)
* Use a neutral operator name in the Alinity m fixture ([49117f9](https://github.com/deforay/intelis-interfacing/commit/49117f9))
* Wait for received data to be saved before restarting ([94cd17a](https://github.com/deforay/intelis-interfacing/commit/94cd17a))

## <small>4.8.4 (2026-10-27)</small>

* Keep the status letter the analyzer sent with each result ([3940a70](https://github.com/deforay/intelis-interfacing/commit/3940a70))
* Release 4.8.4 (#97) ([6083c6b](https://github.com/deforay/intelis-interfacing/commit/6083c6b)), closes [#97](https://github.com/deforay/intelis-interfacing/issues/97)
* Show French failure outcomes as Failed, and compare status when reprocessing ([2001ab6](https://github.com/deforay/intelis-interfacing/commit/2001ab6))
* Show the result status apart from the LIS sync state ([ab1dbe5](https://github.com/deforay/intelis-interfacing/commit/ab1dbe5))

## <small>4.8.3 (2026-10-22)</small>

* Generate release notes in one build job only (#93) ([3688fa8](https://github.com/deforay/intelis-interfacing/commit/3688fa8)), closes [#93](https://github.com/deforay/intelis-interfacing/issues/93)
* Release 4.8.3 (#95) ([bd71334](https://github.com/deforay/intelis-interfacing/commit/bd71334)), closes [#95](https://github.com/deforay/intelis-interfacing/issues/95)
* Repair a missing MySQL table without a restart ([9b13a3a](https://github.com/deforay/intelis-interfacing/commit/9b13a3a))
* Test that a search containing ! finds its transmission ([a78fe01](https://github.com/deforay/intelis-interfacing/commit/a78fe01))
* Upgrade Angular to 22.2.3 for the router advisories ([24420a5](https://github.com/deforay/intelis-interfacing/commit/24420a5))

## <small>4.8.2 (2026-10-19)</small>

* Add Open Logs Folder to Settings, and point the repair dialog at it (#89) ([6ccd198](https://github.com/deforay/intelis-interfacing/commit/6ccd198)), closes [#89](https://github.com/deforay/intelis-interfacing/issues/89)
* Flatten the MySQL resync promise chain (#88) ([c139a6b](https://github.com/deforay/intelis-interfacing/commit/c139a6b)), closes [#88](https://github.com/deforay/intelis-interfacing/issues/88)
* Keep HL7 control IDs within 20 characters (#91) ([68d1a87](https://github.com/deforay/intelis-interfacing/commit/68d1a87)), closes [#91](https://github.com/deforay/intelis-interfacing/issues/91)
* Release 4.8.2 (#92) ([0906e29](https://github.com/deforay/intelis-interfacing/commit/0906e29)), closes [#92](https://github.com/deforay/intelis-interfacing/issues/92)
* Use randomUUID instead of Math.random for reply channels and ACK IDs (#90) ([ef39f4d](https://github.com/deforay/intelis-interfacing/commit/ef39f4d)), closes [#90](https://github.com/deforay/intelis-interfacing/issues/90)

## <small>4.8.1 (2026-10-18)</small>

* Build Linux in electronuserland/builder:24 rather than latest ([01073b1](https://github.com/deforay/intelis-interfacing/commit/01073b1))
* Call parseInt and isNaN through Number ([49faa6b](https://github.com/deforay/intelis-interfacing/commit/49faa6b))
* Check every commit after the ledger's start, not after its newest entry ([e4c7e4d](https://github.com/deforay/intelis-interfacing/commit/e4c7e4d))
* Clear each database's replay flag once that database has replayed ([8f692a1](https://github.com/deforay/intelis-interfacing/commit/8f692a1))
* Clone settings with structuredClone ([3c3e135](https://github.com/deforay/intelis-interfacing/commit/3c3e135))
* Correct the docs against the code ([605dcce](https://github.com/deforay/intelis-interfacing/commit/605dcce)), closes [#result-forwarding](https://github.com/deforay/intelis-interfacing/issues/result-forwarding)
* Document the automatic database repair and the restart notice (#85) ([827a0fc](https://github.com/deforay/intelis-interfacing/commit/827a0fc)), closes [#85](https://github.com/deforay/intelis-interfacing/issues/85)
* Drop null from unions that already allow any ([3bbcd19](https://github.com/deforay/intelis-interfacing/commit/3bbcd19))
* Handle every promise SonarCloud's reliability rules flag ([278c43c](https://github.com/deforay/intelis-interfacing/commit/278c43c))
* Import Node built-ins with the node: prefix ([62f8c74](https://github.com/deforay/intelis-interfacing/commit/62f8c74))
* Keep the review mark in .git/reviewed instead of a commit ([07a4cd7](https://github.com/deforay/intelis-interfacing/commit/07a4cd7))
* Mark members that are never reassigned as readonly ([6dbb21e](https://github.com/deforay/intelis-interfacing/commit/6dbb21e))
* Move unit tests to Vitest 5 ([7644391](https://github.com/deforay/intelis-interfacing/commit/7644391))
* Name positional parameters and repeated values in the install scripts ([b455dfb](https://github.com/deforay/intelis-interfacing/commit/b455dfb))
* Read the main checkout's .env when bin/review runs in a worktree ([cfbf112](https://github.com/deforay/intelis-interfacing/commit/cfbf112))
* Record the read of 31e4ad7..438f28f ([79b6fb8](https://github.com/deforay/intelis-interfacing/commit/79b6fb8))
* Record the read of 49ae24a..c245f3c ([31e4ad7](https://github.com/deforay/intelis-interfacing/commit/31e4ad7))
* Refer to this directly instead of through a that alias ([0106d69](https://github.com/deforay/intelis-interfacing/commit/0106d69))
* Refresh dependencies ([e058246](https://github.com/deforay/intelis-interfacing/commit/e058246))
* Release 4.8.1 ([337387f](https://github.com/deforay/intelis-interfacing/commit/337387f))
* Remove empty stylesheets and a commented-out logo ([0d98272](https://github.com/deforay/intelis-interfacing/commit/0d98272))
* Remove notifications with Element.remove ([a516ae7](https://github.com/deforay/intelis-interfacing/commit/a516ae7))
* Remove the unused mysql-test-connection handler ([a232f5f](https://github.com/deforay/intelis-interfacing/commit/a232f5f))
* Repair database drift without a restart, and restart only when that fails ([629859a](https://github.com/deforay/intelis-interfacing/commit/629859a))
* Review with a per-commit ledger, a refuting pass and a fallback reader ([acff009](https://github.com/deforay/intelis-interfacing/commit/acff009))
* Show the log cleanup message as soon as it is known ([7d81902](https://github.com/deforay/intelis-interfacing/commit/7d81902))
* Simplify the audit, migration, safety and packaging scripts ([62c046a](https://github.com/deforay/intelis-interfacing/commit/62c046a))
* Simplify the docs navigation and widen what search finds ([c748122](https://github.com/deforay/intelis-interfacing/commit/c748122))
* Test search escaping, Basic authentication and the settled-results check ([883092e](https://github.com/deforay/intelis-interfacing/commit/883092e))
* Test the byte decoder and the HTML entity decoder ([322066a](https://github.com/deforay/intelis-interfacing/commit/322066a))
* Trim trailing slashes from URLs without a regex ([aa22b29](https://github.com/deforay/intelis-interfacing/commit/aa22b29))
* Unnest ternaries, template literals and resync callbacks ([ef2fff6](https://github.com/deforay/intelis-interfacing/commit/ef2fff6))
* Use built-ins that say what the code means ([7fa7c6a](https://github.com/deforay/intelis-interfacing/commit/7fa7c6a))
* Use button and dialog elements in Settings ([8b7d085](https://github.com/deforay/intelis-interfacing/commit/8b7d085))
* Use optional chaining for guarded property reads ([122d6a7](https://github.com/deforay/intelis-interfacing/commit/122d6a7))
* Use replaceAll for literal global replacements ([2d887ca](https://github.com/deforay/intelis-interfacing/commit/2d887ca))
* Write HL7 and ASTM delimiters with String.raw ([487bb31](https://github.com/deforay/intelis-interfacing/commit/487bb31))

## 4.8.0 (2026-09-24)

* Clear the SonarCloud findings on background compaction ([c012ac2](https://github.com/deforay/intelis-interfacing/commit/c012ac2))
* Clear the SonarCloud findings on the time zone work ([c99b842](https://github.com/deforay/intelis-interfacing/commit/c99b842))
* Collapse result rules to one line when there are none ([017a000](https://github.com/deforay/intelis-interfacing/commit/017a000))
* Compact older results by themselves after an upgrade ([564f0b7](https://github.com/deforay/intelis-interfacing/commit/564f0b7))
* Compact only settled results, and shrink the file at the next start ([157cdf9](https://github.com/deforay/intelis-interfacing/commit/157cdf9))
* Count only certain cases as having no results ([8c97b69](https://github.com/deforay/intelis-interfacing/commit/8c97b69))
* Count space freed by a failed run, and always rebuild MySQL ([a219710](https://github.com/deforay/intelis-interfacing/commit/a219710))
* Count transmissions with no results apart from failures ([3f11c17](https://github.com/deforay/intelis-interfacing/commit/3f11c17))
* Hold background compaction while an operator run is active ([f709ddb](https://github.com/deforay/intelis-interfacing/commit/f709ddb))
* Keep each specimen's own result when skipping run-time ranges ([826871b](https://github.com/deforay/intelis-interfacing/commit/826871b))
* Keep each transmission once and reprocess raw data by filter ([ad2023d](https://github.com/deforay/intelis-interfacing/commit/ad2023d))
* Keep keyboard focus in the copy-rules menu ([9959f38](https://github.com/deforay/intelis-interfacing/commit/9959f38))
* Keep the compaction record out of exported settings ([1d0893e](https://github.com/deforay/intelis-interfacing/commit/1d0893e))
* Lay out each instrument as full-width rows of fields ([1c08843](https://github.com/deforay/intelis-interfacing/commit/1c08843))
* Let Clear reset a Raw Data date the field could not read ([fe29039](https://github.com/deforay/intelis-interfacing/commit/fe29039))
* Never store an HL7 run-time range as a result ([0999d69](https://github.com/deforay/intelis-interfacing/commit/0999d69))
* Rebuild MySQL even when nothing is left to link ([0b31e51](https://github.com/deforay/intelis-interfacing/commit/0b31e51))
* Record received times in a Settings time zone ([24c5a6c](https://github.com/deforay/intelis-interfacing/commit/24c5a6c))
* Record the read of 151a28f..c79df40 ([1b48bd7](https://github.com/deforay/intelis-interfacing/commit/1b48bd7))
* Record the read of 3c3bcef..d71c806 ([49ae24a](https://github.com/deforay/intelis-interfacing/commit/49ae24a))
* Record the read of 65fca38..8d4c8a6 ([d19766c](https://github.com/deforay/intelis-interfacing/commit/d19766c))
* Record the read of 8d4c8a6..151a28f ([bedbbce](https://github.com/deforay/intelis-interfacing/commit/bedbbce))
* Record the read of 9959f38..65fca38 ([ea50d2a](https://github.com/deforay/intelis-interfacing/commit/ea50d2a))
* Record the read of ad2f19e..3c3bcef ([3600525](https://github.com/deforay/intelis-interfacing/commit/3600525))
* Record the read of c79df40..ee5aa9a ([fd715f4](https://github.com/deforay/intelis-interfacing/commit/fd715f4))
* Record the read of ee5aa9a..ad2f19e ([17e03f5](https://github.com/deforay/intelis-interfacing/commit/17e03f5))
* Refuse a typed day that is not a real day in the Raw Data filter ([ce529e3](https://github.com/deforay/intelis-interfacing/commit/ce529e3))
* Release 4.8.0 ([dca2dda](https://github.com/deforay/intelis-interfacing/commit/dca2dda))
* Rename Date Format to Display Date Format ([0d24676](https://github.com/deforay/intelis-interfacing/commit/0d24676))
* Report reprocessing that did not read everything ([9260266](https://github.com/deforay/intelis-interfacing/commit/9260266))
* Report the app's own version when running unpackaged ([8e7908b](https://github.com/deforay/intelis-interfacing/commit/8e7908b))
* Rewrite SQLite only at start, and let Compact Storage restart for it ([0617b2f](https://github.com/deforay/intelis-interfacing/commit/0617b2f))
* Show a progress window during the start-up rewrite ([f989ecd](https://github.com/deforay/intelis-interfacing/commit/f989ecd))
* Show Raw Data date fields in the Display Date Format ([588f2e7](https://github.com/deforay/intelis-interfacing/commit/588f2e7))
* Show System settings two fields to a row ([adece97](https://github.com/deforay/intelis-interfacing/commit/adece97))

## 4.7.0 (2026-09-23)

* Log no more than 4 KB of a message ([ab366f7](https://github.com/deforay/intelis-interfacing/commit/ab366f7))
* Read an HL7 message that shares a TCP read with ASTM bytes ([69181d4](https://github.com/deforay/intelis-interfacing/commit/69181d4))
* Read every GeneXpert outcome and refuse a message in the other protocol ([0217ec6](https://github.com/deforay/intelis-interfacing/commit/0217ec6))
* Record the read of 5d5c862..b956a87 ([be8e6b3](https://github.com/deforay/intelis-interfacing/commit/be8e6b3))
* Release 4.7.0 ([b956a87](https://github.com/deforay/intelis-interfacing/commit/b956a87))
* Say when a value is stored with the analyzer's own outcome name ([5aeb579](https://github.com/deforay/intelis-interfacing/commit/5aeb579))
* Set the protocol an analyzer is known to send when its type is chosen ([13f73e4](https://github.com/deforay/intelis-interfacing/commit/13f73e4))

## 4.6.0 (2026-09-16)

* Give the buffer-limit tests time to decode several megabytes ([5751044](https://github.com/deforay/intelis-interfacing/commit/5751044))
* Install the documentation build from hashed, locked dependencies ([81e93df](https://github.com/deforay/intelis-interfacing/commit/81e93df))
* Let the laboratory choose how dates are shown ([65dcda8](https://github.com/deforay/intelis-interfacing/commit/65dcda8))
* Refresh dependencies ([dc799eb](https://github.com/deforay/intelis-interfacing/commit/dc799eb))
* Release 4.6.0 ([5d5c862](https://github.com/deforay/intelis-interfacing/commit/5d5c862))
* Settle the smaller maintainability findings ([6b11382](https://github.com/deforay/intelis-interfacing/commit/6b11382))
* Settle what the quality analysis found in the console and settings ([4c3a460](https://github.com/deforay/intelis-interfacing/commit/4c3a460))
* Show a date as stored unless all of it is a real date ([5a974a2](https://github.com/deforay/intelis-interfacing/commit/5a974a2))

## 4.5.0 (2026-09-16)

* Keep the sync status on screen in the results table ([9e86335](https://github.com/deforay/intelis-interfacing/commit/9e86335))
* Let each instrument's result rules say what to store for a result ([3cb68c7](https://github.com/deforay/intelis-interfacing/commit/3cb68c7))
* Name no laboratory or place in the capture fixtures ([954d4b4](https://github.com/deforay/intelis-interfacing/commit/954d4b4))
* Quote the docs install command so the workflow parses ([24d421e](https://github.com/deforay/intelis-interfacing/commit/24d421e))
* Release 4.5.0 ([e5b18bf](https://github.com/deforay/intelis-interfacing/commit/e5b18bf))

## 4.4.0 (2026-09-16)

* Close the paths Sonar found into files, releases and installs ([af8f589](https://github.com/deforay/intelis-interfacing/commit/af8f589)), closes [softprops/action-#release](https://github.com/softprops/action-/issues/release)
* Forward results to any HTTP receiver ([a13ab26](https://github.com/deforay/intelis-interfacing/commit/a13ab26))
* Give every form field a label a screen reader can find ([7befb82](https://github.com/deforay/intelis-interfacing/commit/7befb82))
* Measure unit test coverage ([a2e2f83](https://github.com/deforay/intelis-interfacing/commit/a2e2f83))
* Never lose an ASTM result quietly, however the bytes arrive ([14f7c78](https://github.com/deforay/intelis-interfacing/commit/14f7c78))
* Read each specimen of a batch HL7 message from its own segments ([a0e3928](https://github.com/deforay/intelis-interfacing/commit/a0e3928))
* Read results back from stored ASTM the way they were read live ([c2d9da7](https://github.com/deforay/intelis-interfacing/commit/c2d9da7))
* Release 4.4.0 ([fe6c518](https://github.com/deforay/intelis-interfacing/commit/fe6c518))
* Remove what Sonar found unused ([f4a549a](https://github.com/deforay/intelis-interfacing/commit/f4a549a))
* Replay Roche TaqMan results as the analyzer logs them ([80a9515](https://github.com/deforay/intelis-interfacing/commit/80a9515))
* Reprocess a stored transmission exactly as it was read live ([6022bc2](https://github.com/deforay/intelis-interfacing/commit/6022bc2))
* Stop configuring a platform this tool does not ship for ([3c71f4b](https://github.com/deforay/intelis-interfacing/commit/3c71f4b))

## 4.3.0 (2026-09-05)

* Check the version installed, and stop the test passing when it fails ([eba7769](https://github.com/deforay/intelis-interfacing/commit/eba7769))
* Do not call a failed install a completed one ([87a8837](https://github.com/deforay/intelis-interfacing/commit/87a8837))
* Do not call a half-installed package a working one ([b4f105c](https://github.com/deforay/intelis-interfacing/commit/b4f105c))
* Do not fail the build when the audit could not be run ([546f86f](https://github.com/deforay/intelis-interfacing/commit/546f86f))
* Document raw data, and what recovering from it really costs ([d92f0e9](https://github.com/deforay/intelis-interfacing/commit/d92f0e9))
* Fix what the read of 5e1ca4e..546f86f found ([38bce79](https://github.com/deforay/intelis-interfacing/commit/38bce79))
* Name the data directory instead of deriving it from the product ([80d784a](https://github.com/deforay/intelis-interfacing/commit/80d784a))
* Publish a documentation site, and let the README point at it ([9997a0a](https://github.com/deforay/intelis-interfacing/commit/9997a0a))
* Read a package's status the way dpkg means it ([2067d1d](https://github.com/deforay/intelis-interfacing/commit/2067d1d))
* Record the read of 546f86f..2067d1d ([1bc7316](https://github.com/deforay/intelis-interfacing/commit/1bc7316))
* Release 4.3.0 ([c2d349a](https://github.com/deforay/intelis-interfacing/commit/c2d349a))
* Rename the product to intelis-interfacing ([88e44ad](https://github.com/deforay/intelis-interfacing/commit/88e44ad))
* Render the documentation icons, and keep the review process off the site ([87ee0d1](https://github.com/deforay/intelis-interfacing/commit/87ee0d1))
* Stop tracking two files .gitignore already excludes ([fd55495](https://github.com/deforay/intelis-interfacing/commit/fd55495))
* Tell the operator when a newer version has been published ([d9ea3a5](https://github.com/deforay/intelis-interfacing/commit/d9ea3a5))

## <small>4.2.1 (2026-09-04)</small>

* Add a second reader, and a record of what it has read ([7663e16](https://github.com/deforay/intelis-interfacing/commit/7663e16))
* Do not lose a block that was waiting for its terminator ([23b63c5](https://github.com/deforay/intelis-interfacing/commit/23b63c5))
* Fix what the read of 991e072..7663e16 found ([4283d0d](https://github.com/deforay/intelis-interfacing/commit/4283d0d))
* Record the read of 7663e16..5e1ca4e ([50c4a7c](https://github.com/deforay/intelis-interfacing/commit/50c4a7c))
* Record the read of 991e072..7663e16 ([f27b320](https://github.com/deforay/intelis-interfacing/commit/f27b320))
* Release 4.2.1 ([5e1ca4e](https://github.com/deforay/intelis-interfacing/commit/5e1ca4e))
* Replay the French GeneXpert 6.5 capture from Haut-Katanga ([a0258b7](https://github.com/deforay/intelis-interfacing/commit/a0258b7))

## 4.2.0 (2026-09-03)

* Add wire-level ASTM and HL7 conformance tests and fix the defects they found ([bc97845](https://github.com/deforay/intelis-interfacing/commit/bc97845))
* Pick up the fast-uri advisory fix in the app package ([c0d2428](https://github.com/deforay/intelis-interfacing/commit/c0d2428))
* Release 4.2.0 ([d9607e2](https://github.com/deforay/intelis-interfacing/commit/d9607e2))
* Replay production analyzer captures in tests and fix what they revealed ([7129b81](https://github.com/deforay/intelis-interfacing/commit/7129b81))
* Store analyzer values exactly as sent ([f3e096c](https://github.com/deforay/intelis-interfacing/commit/f3e096c))
* Update Electron 44, ESLint 10, ngx-translate 18, uuid 14, Font Awesome 7 and tooling ([d3f9aff](https://github.com/deforay/intelis-interfacing/commit/d3f9aff))
* Update to Angular 22, TypeScript 6 and angular-eslint 22 ([81ae5f1](https://github.com/deforay/intelis-interfacing/commit/81ae5f1))

## <small>4.1.16 (2026-09-02)</small>

* Fail the build on changes that would make the privileged renderer unsafe ([174842b](https://github.com/deforay/intelis-interfacing/commit/174842b))
* README updated ([2bf7a7b](https://github.com/deforay/intelis-interfacing/commit/2bf7a7b))
* Release 4.1.16 ([ce1f215](https://github.com/deforay/intelis-interfacing/commit/ce1f215))
* Update mysql2, typescript-eslint and wait-on ([1ae57ac](https://github.com/deforay/intelis-interfacing/commit/1ae57ac))
* Verify ASTM checksums, send NAK on corrupt frames, wrap frame numbers, and frame HL7 by MLLP block ([8acd239](https://github.com/deforay/intelis-interfacing/commit/8acd239))

## <small>4.1.15 (2026-08-13)</small>

* Move to Electron 43 ([0553184](https://github.com/deforay/intelis-interfacing/commit/0553184))
* Release 4.1.15 ([991e072](https://github.com/deforay/intelis-interfacing/commit/991e072))

## <small>4.1.14 (2026-08-13)</small>

* Release 4.1.12 ([28f105b](https://github.com/deforay/intelis-interfacing/commit/28f105b))
* Release 4.1.13 ([308218f](https://github.com/deforay/intelis-interfacing/commit/308218f))
* Release 4.1.14 ([dd53cc7](https://github.com/deforay/intelis-interfacing/commit/dd53cc7))
* Update Angular to the current 21.2.x patches ([2804c19](https://github.com/deforay/intelis-interfacing/commit/2804c19))
* Update Angular, Electron and audited transitive dependencies ([22dcbc2](https://github.com/deforay/intelis-interfacing/commit/22dcbc2))

## <small>4.1.11 (2026-08-03)</small>

* Back settings up on change rather than on a timer ([4e6d373](https://github.com/deforay/intelis-interfacing/commit/4e6d373))
* Make releases single-step and fail-fast ([fffc25c](https://github.com/deforay/intelis-interfacing/commit/fffc25c))
* Make settings backup and restore complete and automatic ([e2b6b4a](https://github.com/deforay/intelis-interfacing/commit/e2b6b4a))
* Package the shared/ modules the main process imports ([710e7d5](https://github.com/deforay/intelis-interfacing/commit/710e7d5))
* Release 4.1.11 ([0aecdee](https://github.com/deforay/intelis-interfacing/commit/0aecdee))
* Scope release write permissions to the jobs that publish ([8bab2da](https://github.com/deforay/intelis-interfacing/commit/8bab2da)), closes [action-#release](https://github.com/action-/issues/release)
* Stop the Windows portable build overwriting the installer ([7dbdcbf](https://github.com/deforay/intelis-interfacing/commit/7dbdcbf))
* Thin old backups by week and month instead of by count alone ([0aaed4f](https://github.com/deforay/intelis-interfacing/commit/0aaed4f))

## <small>4.1.10 (2026-08-03)</small>

* Add LIS connection setup ([f97e4ba](https://github.com/deforay/intelis-interfacing/commit/f97e4ba))
* Add local telemetry storage (#63) ([0459b15](https://github.com/deforay/intelis-interfacing/commit/0459b15)), closes [#63](https://github.com/deforay/intelis-interfacing/issues/63)
* Add managed result delivery (#66) ([38ede87](https://github.com/deforay/intelis-interfacing/commit/38ede87)), closes [#66](https://github.com/deforay/intelis-interfacing/issues/66)
* Add safe log housekeeping (#69) ([0e4dde1](https://github.com/deforay/intelis-interfacing/commit/0e4dde1)), closes [#69](https://github.com/deforay/intelis-interfacing/issues/69)
* Add usage statistics delivery (#72) ([a900e27](https://github.com/deforay/intelis-interfacing/commit/a900e27)), closes [#72](https://github.com/deforay/intelis-interfacing/issues/72)
* Fix ASTM sample identifiers (#64) ([ccd1fa0](https://github.com/deforay/intelis-interfacing/commit/ccd1fa0)), closes [#64](https://github.com/deforay/intelis-interfacing/issues/64)
* Fix dependency audit (#73) ([82acc60](https://github.com/deforay/intelis-interfacing/commit/82acc60)), closes [#73](https://github.com/deforay/intelis-interfacing/issues/73)
* Fix install URL branch in README ([c96147d](https://github.com/deforay/intelis-interfacing/commit/c96147d))
* Fix tray icon size (#65) ([ff1264d](https://github.com/deforay/intelis-interfacing/commit/ff1264d)), closes [#65](https://github.com/deforay/intelis-interfacing/issues/65)
* Improve log hygiene (#61) ([4d8b2e6](https://github.com/deforay/intelis-interfacing/commit/4d8b2e6)), closes [#61](https://github.com/deforay/intelis-interfacing/issues/61)
* Limit connection failure events (#67) ([a180ecf](https://github.com/deforay/intelis-interfacing/commit/a180ecf)), closes [#67](https://github.com/deforay/intelis-interfacing/issues/67)
* Prevent log queue deadlock and unbounded growth ([1ffdb48](https://github.com/deforay/intelis-interfacing/commit/1ffdb48))
* Reduce connection log noise (#68) ([734c7c9](https://github.com/deforay/intelis-interfacing/commit/734c7c9)), closes [#68](https://github.com/deforay/intelis-interfacing/issues/68)
* Release 4.1.10 ([6325b91](https://github.com/deforay/intelis-interfacing/commit/6325b91))
* Shorten connection codes ([b288322](https://github.com/deforay/intelis-interfacing/commit/b288322))
* Simplify log cleanup summary (#70) ([f847aec](https://github.com/deforay/intelis-interfacing/commit/f847aec)), closes [#70](https://github.com/deforay/intelis-interfacing/issues/70)
* Suppress retry stop logs (#71) ([5e69ac4](https://github.com/deforay/intelis-interfacing/commit/5e69ac4)), closes [#71](https://github.com/deforay/intelis-interfacing/issues/71)

## <small>4.1.9 (2026-07-15)</small>

* Harden result replication ([a2082ce](https://github.com/deforay/intelis-interfacing/commit/a2082ce))
* Improve console logs ([61c3bcf](https://github.com/deforay/intelis-interfacing/commit/61c3bcf))
* Release 4.1.9 ([42e43be](https://github.com/deforay/intelis-interfacing/commit/42e43be))

## <small>4.1.8 (2026-07-15)</small>

* Add reliability tests (#53) ([c6187f1](https://github.com/deforay/intelis-interfacing/commit/c6187f1)), closes [#53](https://github.com/deforay/intelis-interfacing/issues/53)
* Fix console log display (#58) ([3f4d331](https://github.com/deforay/intelis-interfacing/commit/3f4d331)), closes [#58](https://github.com/deforay/intelis-interfacing/issues/58)
* Fix migration CI (#54) ([0745c8d](https://github.com/deforay/intelis-interfacing/commit/0745c8d)), closes [#54](https://github.com/deforay/intelis-interfacing/issues/54)
* Fix SQLite backups ([5ea51a1](https://github.com/deforay/intelis-interfacing/commit/5ea51a1))
* Harden result reprocessing (#57) ([3037f30](https://github.com/deforay/intelis-interfacing/commit/3037f30)), closes [#57](https://github.com/deforay/intelis-interfacing/issues/57)
* Limit protocol buffers (#55) ([b66f355](https://github.com/deforay/intelis-interfacing/commit/b66f355)), closes [#55](https://github.com/deforay/intelis-interfacing/issues/55)
* Release 4.1.8 (#59) ([732bb7e](https://github.com/deforay/intelis-interfacing/commit/732bb7e)), closes [#59](https://github.com/deforay/intelis-interfacing/issues/59)
* Type SQLite backups ([6489b34](https://github.com/deforay/intelis-interfacing/commit/6489b34))

## <small>4.1.7 (2026-07-14)</small>

* Fix release lockfiles (#52) ([0b4b95a](https://github.com/deforay/intelis-interfacing/commit/0b4b95a)), closes [#52](https://github.com/deforay/intelis-interfacing/issues/52)

## <small>4.1.6 (2026-07-14)</small>

* Document curl install usage in install.sh header ([f2b362b](https://github.com/deforay/intelis-interfacing/commit/f2b362b))
* Pin Windows CI to windows-2022 to fix native module build (#51) ([3bf6de4](https://github.com/deforay/intelis-interfacing/commit/3bf6de4)), closes [#51](https://github.com/deforay/intelis-interfacing/issues/51)
* Release 4.1.6 reliability update ([19b3544](https://github.com/deforay/intelis-interfacing/commit/19b3544))

## <small>4.1.5 (2026-05-26)</small>

* Generalize LIMS-pull comment — any external LIS, not just PHP ([a9e2f8a](https://github.com/deforay/intelis-interfacing/commit/a9e2f8a))
* Version 4.1.5 — Build with generalized LIMS-pull comment ([b87c497](https://github.com/deforay/intelis-interfacing/commit/b87c497))

## <small>4.1.4 (2026-05-26)</small>

* Version 4.1.4 — Surface LIMS sync updates within 30s ([7eb2ef3](https://github.com/deforay/intelis-interfacing/commit/7eb2ef3))

## <small>4.1.3 (2026-05-26)</small>

* Render console log messages as text instead of trusted HTML ([70f0529](https://github.com/deforay/intelis-interfacing/commit/70f0529))
* Version 4.1.3 — Batch MySQL/SQLite resync, slow background timers ([b9f0432](https://github.com/deforay/intelis-interfacing/commit/b9f0432))

## <small>4.1.2 (2026-05-26)</small>

* Version 4.1.2 — Speed up console log rendering, clearer EADDRNOTAVAIL message ([45ce003](https://github.com/deforay/intelis-interfacing/commit/45ce003))

## <small>4.1.1 (2026-04-20)</small>

* Version 4.1.1 — Restart TCP server after errors, heartbeat while idle ([acf54dd](https://github.com/deforay/intelis-interfacing/commit/acf54dd))

## 4.1.0 (2026-04-16)

* Version 4.1.0 — Log table name and query in MySQL error paths ([fb0f2b4](https://github.com/deforay/intelis-interfacing/commit/fb0f2b4))

## <small>4.0.9 (2026-04-16)</small>

* Version 4.0.9 — Restore missing orders.instrument_id migration ([ee2c62e](https://github.com/deforay/intelis-interfacing/commit/ee2c62e))

## <small>4.0.8 (2026-04-16)</small>

* Filter MySQL sync insert columns ([9eeb6ef](https://github.com/deforay/intelis-interfacing/commit/9eeb6ef))

## <small>4.0.7 (2026-04-16)</small>

* Repair MySQL schema before retry ([8ac3ef6](https://github.com/deforay/intelis-interfacing/commit/8ac3ef6))

## <small>4.0.6 (2026-04-16)</small>

* Suppress schema alert log drawer ([84d379f](https://github.com/deforay/intelis-interfacing/commit/84d379f))

## <small>4.0.5 (2026-04-16)</small>

* Fix forced migration replay ([6e6703e](https://github.com/deforay/intelis-interfacing/commit/6e6703e))
* Fix installer temp cleanup trap ([1a69a11](https://github.com/deforay/intelis-interfacing/commit/1a69a11))

## <small>4.0.4 (2026-04-15)</small>

* Add GitHub release installer script ([addf1ab](https://github.com/deforay/intelis-interfacing/commit/addf1ab))
* Version 4.0.4 — Permissive MySQL migrations + drop AFTER clause ([acdbe79](https://github.com/deforay/intelis-interfacing/commit/acdbe79))

## <small>4.0.3 (2026-04-09)</small>

* Version 4.0.3 — Daily SQLite backups + WAL orphan cleanup ([384b242](https://github.com/deforay/intelis-interfacing/commit/384b242))

## <small>4.0.2 (2026-04-09)</small>

* Version 4.0.2 — Self-healing migrations + actionable schema-error dialog ([8888ed1](https://github.com/deforay/intelis-interfacing/commit/8888ed1))
* CI: make Windows build opt-in via workflow_dispatch ([9e76f01](https://github.com/deforay/intelis-interfacing/commit/9e76f01))

## <small>4.0.1 (2026-04-09)</small>

* Version 4.0.1 — Fix SQLite migrations not running on fresh installs ([7b5337f](https://github.com/deforay/intelis-interfacing/commit/7b5337f))

## 4.0.0 (2026-03-31)

* Version 4.0.0 — Upgrade to Angular 21 + Electron 41 ([cccd1f2](https://github.com/deforay/intelis-interfacing/commit/cccd1f2))

## <small>3.2.9 (2026-03-30)</small>

* Improved README ([75d2ed8](https://github.com/deforay/intelis-interfacing/commit/75d2ed8))
* Textual changes in index.html ([e5fe7b0](https://github.com/deforay/intelis-interfacing/commit/e5fe7b0))
* Version 3.2.9 ([b62b629](https://github.com/deforay/intelis-interfacing/commit/b62b629))

## <small>3.2.8 (2026-03-23)</small>

* Version 3.2.8 ([743427f](https://github.com/deforay/intelis-interfacing/commit/743427f))

## <small>3.2.7 (2026-03-23)</small>

* Add sidebar setup indicators and fix settings import ([f2f7dcb](https://github.com/deforay/intelis-interfacing/commit/f2f7dcb))
* Redesign settings page with sidebar navigation and add LIS API integration ([9bc85e1](https://github.com/deforay/intelis-interfacing/commit/9bc85e1))
* Version 3.2.7 ([34061d2](https://github.com/deforay/intelis-interfacing/commit/34061d2))

## <small>3.2.6 (2026-03-22)</small>

* Fix migration reruns and capture app errors ([04f2e87](https://github.com/deforay/intelis-interfacing/commit/04f2e87))
* Version 3.2.6 ([29d1b03](https://github.com/deforay/intelis-interfacing/commit/29d1b03))

## <small>3.2.5 (2026-03-17)</small>

* Version 3.2.5 ([6cf1a75](https://github.com/deforay/intelis-interfacing/commit/6cf1a75))

## <small>3.2.4 (2026-02-20)</small>

* Stop tracking local VS Code settings ([e4d93e5](https://github.com/deforay/intelis-interfacing/commit/e4d93e5))
* Version 3.2.4 ([6490b52](https://github.com/deforay/intelis-interfacing/commit/6490b52))

## <small>3.2.3 (2026-02-20)</small>

* Version 3.2.3 ([c54c2e8](https://github.com/deforay/intelis-interfacing/commit/c54c2e8))

## <small>3.2.2 (2026-02-04)</small>

* Handle OBX-8 BT results for Roche Cobas ([7abe79d](https://github.com/deforay/intelis-interfacing/commit/7abe79d))

## <small>3.2.1 (2026-02-04)</small>

* Added tag v3.2.0 for changeset 6c5a59ad7162 ([a588b84](https://github.com/deforay/intelis-interfacing/commit/a588b84))
* Version 3.2.1 ([530fddc](https://github.com/deforay/intelis-interfacing/commit/530fddc))

## 3.2.0 (2025-12-31)

* Added tag v3.1.9 for changeset 6b7dedaa1575 ([5d2d315](https://github.com/deforay/intelis-interfacing/commit/5d2d315))
* Improved migrations. Version 3.2.0 ([4872cd8](https://github.com/deforay/intelis-interfacing/commit/4872cd8))

## <small>3.1.9 (2025-11-06)</small>

* Added tag v3.1.8 for changeset 7cd112a05fbf ([eea4fa2](https://github.com/deforay/intelis-interfacing/commit/eea4fa2))
* Fixes and improvements ([76c44e4](https://github.com/deforay/intelis-interfacing/commit/76c44e4))

## <small>3.1.8 (2025-11-04)</small>

* Added tag v3.1.7 for changeset 7c97ffb9ef91 ([f805492](https://github.com/deforay/intelis-interfacing/commit/f805492))
* Improved logging service. Multiple fixes for app performance ([cf2dfcc](https://github.com/deforay/intelis-interfacing/commit/cf2dfcc))
* Minor fix in github action ([49bb5fa](https://github.com/deforay/intelis-interfacing/commit/49bb5fa))
* Minor fix in github action ([d06fc70](https://github.com/deforay/intelis-interfacing/commit/d06fc70))

## <small>3.1.7 (2025-10-30)</small>

* Added tag v3.1.6 for changeset 1e1cee48302d ([5c6709c](https://github.com/deforay/intelis-interfacing/commit/5c6709c))
* Improved refresh orders functionality ([a116387](https://github.com/deforay/intelis-interfacing/commit/a116387))
* Minor fix in github action ([0d001f1](https://github.com/deforay/intelis-interfacing/commit/0d001f1))
* Minor fix in github action ([1f2b974](https://github.com/deforay/intelis-interfacing/commit/1f2b974))
* Minor UI fix on settings page ([9fe6a18](https://github.com/deforay/intelis-interfacing/commit/9fe6a18))

## <small>3.1.6 (2025-10-30)</small>

* Added tag v3.1.5 for changeset 72eef4e3f6db ([1773e5f](https://github.com/deforay/intelis-interfacing/commit/1773e5f))
* Minor UX improvement on Console page ([cb743a6](https://github.com/deforay/intelis-interfacing/commit/cb743a6))

## <small>3.1.5 (2025-10-30)</small>

* Added tag v3.1.4 for changeset 27a4030803c7 ([7286430](https://github.com/deforay/intelis-interfacing/commit/7286430))
* Removed tag v3.1.4 ([92c88b4](https://github.com/deforay/intelis-interfacing/commit/92c88b4))
* Removed tag v3.1.5 ([4452fe5](https://github.com/deforay/intelis-interfacing/commit/4452fe5))

## <small>3.1.4 (2025-10-30)</small>

*  I have changed dashboard page ([649e3df](https://github.com/deforay/intelis-interfacing/commit/649e3df))
* Add GitHub Actions workflow for building releases ([451c4af](https://github.com/deforay/intelis-interfacing/commit/451c4af))
* Added a new field on Setting page ([1da4f27](https://github.com/deforay/intelis-interfacing/commit/1da4f27))
* Added autoconnect option in settings ([b5df6c8](https://github.com/deforay/intelis-interfacing/commit/b5df6c8))
* Added crypto service ([47a515a](https://github.com/deforay/intelis-interfacing/commit/47a515a))
* Added dev/build.sh ([0da2d8b](https://github.com/deforay/intelis-interfacing/commit/0da2d8b))
* added index check for roche 5800 ([040cae5](https://github.com/deforay/intelis-interfacing/commit/040cae5))
* Added Instrument Type option in settings ([b75023a](https://github.com/deforay/intelis-interfacing/commit/b75023a))
* Added last sync times on Dashboard. Few minor improvements ([908d456](https://github.com/deforay/intelis-interfacing/commit/908d456))
* Added log search and log copy. Many minor improvements on UI and functionality ([ef02e4b](https://github.com/deforay/intelis-interfacing/commit/ef02e4b))
* Added processHL7DataRoche68008800 function ([b8c596f](https://github.com/deforay/intelis-interfacing/commit/b8c596f))
* Added Raw Data Reprocessing. UI changed ([fd6baaa](https://github.com/deforay/intelis-interfacing/commit/fd6baaa))
* Added sqlite capability ([5a769a8](https://github.com/deforay/intelis-interfacing/commit/5a769a8))
* Added tag v3.1.4 for changeset cab8f034aee1 ([49ec326](https://github.com/deforay/intelis-interfacing/commit/49ec326))
* Added tag v3.1.5 for changeset ce6ef8b30f43 ([e816a6f](https://github.com/deforay/intelis-interfacing/commit/e816a6f))
* Added TcpService ([8846bf6](https://github.com/deforay/intelis-interfacing/commit/8846bf6))
* App Updated to latest version of Angular and Electron ([f318ba4](https://github.com/deforay/intelis-interfacing/commit/f318ba4))
* Bump http-cache-semantics from 4.1.0 to 4.1.1 in /app ([4ccdad1](https://github.com/deforay/intelis-interfacing/commit/4ccdad1))
* Bump minimatch and electron-builder ([19afa3f](https://github.com/deforay/intelis-interfacing/commit/19afa3f))
* Bump sqlite3 from 5.1.4 to 5.1.5 ([5cdf504](https://github.com/deforay/intelis-interfacing/commit/5cdf504))
* Bump sqlite3 from 5.1.4 to 5.1.5 in /app ([6c04189](https://github.com/deforay/intelis-interfacing/commit/6c04189))
* Bump webpack and @angular-devkit/build-angular ([dee40d4](https://github.com/deforay/intelis-interfacing/commit/dee40d4))
* Changes in main.ts to avoid background throttling ([04dda53](https://github.com/deforay/intelis-interfacing/commit/04dda53))
* Code refactored ([dcd10c2](https://github.com/deforay/intelis-interfacing/commit/dcd10c2))
* Code Refactored in interface service ([7594ffc](https://github.com/deforay/intelis-interfacing/commit/7594ffc))
* Commit on Settings ([ca407f8](https://github.com/deforay/intelis-interfacing/commit/ca407f8))
* Created Utilities Service ([4117e2c](https://github.com/deforay/intelis-interfacing/commit/4117e2c))
* Downgraded to sqlite3 5.1.6 to ensure cross platform builds ([857efd1](https://github.com/deforay/intelis-interfacing/commit/857efd1))
* Encrypt and Decrypt on mysqlpassword ([8769ecb](https://github.com/deforay/intelis-interfacing/commit/8769ecb))
* Fixed a minor bug in Dashboard Component ([7e4fb01](https://github.com/deforay/intelis-interfacing/commit/7e4fb01))
* Fixed HL7 Parsing. Cleaned up General model ([bc25797](https://github.com/deforay/intelis-interfacing/commit/bc25797))
* Fixed issues in Database and TCP services ([58d6835](https://github.com/deforay/intelis-interfacing/commit/58d6835))
* Fixed MySQL timeout issues and few minor UI changes ([8158670](https://github.com/deforay/intelis-interfacing/commit/8158670))
* Fixed Roche HL7 Issue ([71a66f8](https://github.com/deforay/intelis-interfacing/commit/71a66f8))
* fixed the issue on dashboardcomponent ([543a56a](https://github.com/deforay/intelis-interfacing/commit/543a56a))
* Fixed the issue on fetchlastOrders argument missing ([9b653c4](https://github.com/deforay/intelis-interfacing/commit/9b653c4))
* Fixes for the connectionInProcess param ([ff98d26](https://github.com/deforay/intelis-interfacing/commit/ff98d26))
* Fixes in TCP Transmission ([460c93a](https://github.com/deforay/intelis-interfacing/commit/460c93a))
* i have fixed dashboard button ([3570eba](https://github.com/deforay/intelis-interfacing/commit/3570eba))
* I have fixed the refresh Issue on Console Page ([b37ff8c](https://github.com/deforay/intelis-interfacing/commit/b37ff8c))
* I have fixed the search filter ([239abc5](https://github.com/deforay/intelis-interfacing/commit/239abc5))
* I have Modified the Dashboard Page ([b2b41e1](https://github.com/deforay/intelis-interfacing/commit/b2b41e1))
* Import and Export Function ([6c24cbb](https://github.com/deforay/intelis-interfacing/commit/6c24cbb))
* Improved ASTM and HL7 Processing ([57b722e](https://github.com/deforay/intelis-interfacing/commit/57b722e))
* Improved ASTM handling. Added migrations ([f156998](https://github.com/deforay/intelis-interfacing/commit/f156998))
* Improved connectivity related functionality ([6a6fe8f](https://github.com/deforay/intelis-interfacing/commit/6a6fe8f))
* Improved icons and transmission status ([1a95ce9](https://github.com/deforay/intelis-interfacing/commit/1a95ce9))
* Improved interfaceAutoConnect check ([b241310](https://github.com/deforay/intelis-interfacing/commit/b241310))
* Improved mysql connectin pool settings ([8ea3672](https://github.com/deforay/intelis-interfacing/commit/8ea3672))
* Improved settings handling ([40883cb](https://github.com/deforay/intelis-interfacing/commit/40883cb))
* Improved TCP Connection Service. Improved Dashboard Component ([609e443](https://github.com/deforay/intelis-interfacing/commit/609e443))
* Improved TCP connections ([a36f0ab](https://github.com/deforay/intelis-interfacing/commit/a36f0ab))
* Improvements in HL7 messaging ([e5d3a6e](https://github.com/deforay/intelis-interfacing/commit/e5d3a6e))
* Improvements in TCP Server connection ([4ccebf6](https://github.com/deforay/intelis-interfacing/commit/4ccebf6))
* insert is going on dashboard page table sorting pagination and search ([642501e](https://github.com/deforay/intelis-interfacing/commit/642501e))
* insert is going on raw-data-component ([4e2bb92](https://github.com/deforay/intelis-interfacing/commit/4e2bb92))
* insert is going on re-sync selected records ([e88fc29](https://github.com/deforay/intelis-interfacing/commit/e88fc29))
* Legacy Version ([7274390](https://github.com/deforay/intelis-interfacing/commit/7274390))
* Logic added to split HL7 into individual messages ([1d21956](https://github.com/deforay/intelis-interfacing/commit/1d21956))
* Minor change in HL7 parsing, to pick test_type ([a84b32a](https://github.com/deforay/intelis-interfacing/commit/a84b32a))
* Minor change in settings ([a7dabcd](https://github.com/deforay/intelis-interfacing/commit/a7dabcd))
* Minor change on Dashboard Component ([6b91bf4](https://github.com/deforay/intelis-interfacing/commit/6b91bf4))
* Minor changes - icons updated ([a609595](https://github.com/deforay/intelis-interfacing/commit/a609595))
* Minor config change ([97ac70d](https://github.com/deforay/intelis-interfacing/commit/97ac70d))
* Minor config change ([25704b5](https://github.com/deforay/intelis-interfacing/commit/25704b5))
* Minor CSS improvements on Console ([89ba754](https://github.com/deforay/intelis-interfacing/commit/89ba754))
* Minor error fixed in server disconnection ([40be8f2](https://github.com/deforay/intelis-interfacing/commit/40be8f2))
* Minor fix in ASTM parsing ([875e3d2](https://github.com/deforay/intelis-interfacing/commit/875e3d2))
* Minor fix in Console search ([5b50fd0](https://github.com/deforay/intelis-interfacing/commit/5b50fd0))
* Minor fix in DatabaseService ([5ab79cc](https://github.com/deforay/intelis-interfacing/commit/5ab79cc))
* Minor fix in HL7 ACK message format ([c87d594](https://github.com/deforay/intelis-interfacing/commit/c87d594))
* Minor fix in HL7 processing ([62e6514](https://github.com/deforay/intelis-interfacing/commit/62e6514))
* Minor fix in HL7 processing to handle invalid results ([1c321b6](https://github.com/deforay/intelis-interfacing/commit/1c321b6))
* Minor fix in HL7 processing to pick Sample ID from SAC record in case SPM record does not have resul ([81ef284](https://github.com/deforay/intelis-interfacing/commit/81ef284))
* Minor fix on Dashboard ([319c816](https://github.com/deforay/intelis-interfacing/commit/319c816))
* Minor fix on package.json for Ubuntu build ([4677aff](https://github.com/deforay/intelis-interfacing/commit/4677aff))
* Minor fixes ([54accdb](https://github.com/deforay/intelis-interfacing/commit/54accdb))
* Minor fixes ([7b8b572](https://github.com/deforay/intelis-interfacing/commit/7b8b572))
* Minor fixes ([a195393](https://github.com/deforay/intelis-interfacing/commit/a195393))
* Minor fixes ([349259f](https://github.com/deforay/intelis-interfacing/commit/349259f))
* Minor fixes ([56b49af](https://github.com/deforay/intelis-interfacing/commit/56b49af))
* Minor fixes ([dc92169](https://github.com/deforay/intelis-interfacing/commit/dc92169))
* Minor fixes ([02d4074](https://github.com/deforay/intelis-interfacing/commit/02d4074))
* Minor fixes and improvements ([25d9451](https://github.com/deforay/intelis-interfacing/commit/25d9451))
* Minor fixes and improvements ([a20167a](https://github.com/deforay/intelis-interfacing/commit/a20167a))
* Minor fixes and improvements ([20055d3](https://github.com/deforay/intelis-interfacing/commit/20055d3))
* Minor fixes and improvements ([0c3072f](https://github.com/deforay/intelis-interfacing/commit/0c3072f))
* Minor fixes and updates ([8edf422](https://github.com/deforay/intelis-interfacing/commit/8edf422))
* Minor fixes and updates ([b9af87b](https://github.com/deforay/intelis-interfacing/commit/b9af87b))
* Minor fixes and updates ([5e2f04c](https://github.com/deforay/intelis-interfacing/commit/5e2f04c))
* Minor fixes and updates - version 2.3.1 ([cd4d92f](https://github.com/deforay/intelis-interfacing/commit/cd4d92f))
* Minor fixes in HL7 processing ([97439be](https://github.com/deforay/intelis-interfacing/commit/97439be))
* Minor fixes to handle ASTM results properly ([cde617b](https://github.com/deforay/intelis-interfacing/commit/cde617b))
* Minor improvements in ASTM Data Cleaning ([8f1265d](https://github.com/deforay/intelis-interfacing/commit/8f1265d))
* Minor improvements in ASTM Data Cleaning ([96621b3](https://github.com/deforay/intelis-interfacing/commit/96621b3))
* Minor improvements in ASTM processing. Multiple instrument services WIP ([47b605e](https://github.com/deforay/intelis-interfacing/commit/47b605e))
* Minor improvements in connection param handling ([3291205](https://github.com/deforay/intelis-interfacing/commit/3291205))
* Minor improvements in instrument connection methods ([b219fba](https://github.com/deforay/intelis-interfacing/commit/b219fba))
* Minor improvements in reconnection ([ae26d73](https://github.com/deforay/intelis-interfacing/commit/ae26d73))
* Minor improvements in reconnection ([93a46c0](https://github.com/deforay/intelis-interfacing/commit/93a46c0))
* Minor improvements in TCP Service ([67c0153](https://github.com/deforay/intelis-interfacing/commit/67c0153))
* Minor improvements in TCP Service ([2809e27](https://github.com/deforay/intelis-interfacing/commit/2809e27))
* Minor improvements in TCP Service ([a3de796](https://github.com/deforay/intelis-interfacing/commit/a3de796))
* Minor improvements in UI ([33db55f](https://github.com/deforay/intelis-interfacing/commit/33db55f))
* Minor logger change ([119a2c7](https://github.com/deforay/intelis-interfacing/commit/119a2c7))
* Minor textual changes ([105dc86](https://github.com/deforay/intelis-interfacing/commit/105dc86))
* Minor textual changes on Settings page ([a23efee](https://github.com/deforay/intelis-interfacing/commit/a23efee))
* Minor UI fixes ([b39fd9a](https://github.com/deforay/intelis-interfacing/commit/b39fd9a))
* Minor updates in HL7 ACK ([d05463f](https://github.com/deforay/intelis-interfacing/commit/d05463f))
* Modernized the Console page UI ([26513e0](https://github.com/deforay/intelis-interfacing/commit/26513e0))
* Modify to Export Settings ([c2965e9](https://github.com/deforay/intelis-interfacing/commit/c2965e9))
* Moved sqlite and mysql to ipc main ([83e4112](https://github.com/deforay/intelis-interfacing/commit/83e4112))
* Moved to @vscode/sqlite3 ([4b090f3](https://github.com/deforay/intelis-interfacing/commit/4b090f3))
* Moved to better-sqlite3 ([20627ae](https://github.com/deforay/intelis-interfacing/commit/20627ae))
* Moved to better-sqlite3 ([5a19e41](https://github.com/deforay/intelis-interfacing/commit/5a19e41))
* Multiple instrument support added and tested ([917208f](https://github.com/deforay/intelis-interfacing/commit/917208f))
* Performance improvements ([9fdf375](https://github.com/deforay/intelis-interfacing/commit/9fdf375))
* Refactored database service ([46833c8](https://github.com/deforay/intelis-interfacing/commit/46833c8))
* Refactored database service ([688331b](https://github.com/deforay/intelis-interfacing/commit/688331b))
* Refactored database service ([7d78e28](https://github.com/deforay/intelis-interfacing/commit/7d78e28))
* Refresh Settings Instrument ([10b3f73](https://github.com/deforay/intelis-interfacing/commit/10b3f73))
* Removed notification alerts for recent records fetching. Minor textual changes ([be4b156](https://github.com/deforay/intelis-interfacing/commit/be4b156))
* Removed tag v3.1.4 ([3da318d](https://github.com/deforay/intelis-interfacing/commit/3da318d))
* Removed unused webdriver-manager ([4c43b8e](https://github.com/deforay/intelis-interfacing/commit/4c43b8e))
* Renamed database.service.ts to mysql.service.ts ([b2ef276](https://github.com/deforay/intelis-interfacing/commit/b2ef276))
* Send Test Orders button hidden ([494e52c](https://github.com/deforay/intelis-interfacing/commit/494e52c))
* Separate functions for ASTM/Elecys and ASTM Concatenated added ([c65b3cd](https://github.com/deforay/intelis-interfacing/commit/c65b3cd))
* Separated logs for each instrument. Minor improvements in UI and other functionality ([5a85374](https://github.com/deforay/intelis-interfacing/commit/5a85374))
* Settings page UI improvements ([e471cdf](https://github.com/deforay/intelis-interfacing/commit/e471cdf))
* SQLite Migrations added ([757e24b](https://github.com/deforay/intelis-interfacing/commit/757e24b))
* To complete the Import and Export Settings ([afe682d](https://github.com/deforay/intelis-interfacing/commit/afe682d))
* To Complete the System Tray Menu ([3d3fddc](https://github.com/deforay/intelis-interfacing/commit/3d3fddc))
* to Modify the Tray Icon Path ([9052e16](https://github.com/deforay/intelis-interfacing/commit/9052e16))
* To set the Encryption key ([da2991b](https://github.com/deforay/intelis-interfacing/commit/da2991b))
* Undo Migration Code ([8aa2966](https://github.com/deforay/intelis-interfacing/commit/8aa2966))
* Updated app/package.json ([bb71c01](https://github.com/deforay/intelis-interfacing/commit/bb71c01))
* Updated electron ([8006a2a](https://github.com/deforay/intelis-interfacing/commit/8006a2a))
* Updated Electron and Electron Builder to latest versions ([648d33a](https://github.com/deforay/intelis-interfacing/commit/648d33a))
* Updated npm depencencies ([e7772c0](https://github.com/deforay/intelis-interfacing/commit/e7772c0))
* Updated npm depencencies ([e04872a](https://github.com/deforay/intelis-interfacing/commit/e04872a))
* Updated npm packages ([6646a73](https://github.com/deforay/intelis-interfacing/commit/6646a73))
* Updated npm packages ([74564e9](https://github.com/deforay/intelis-interfacing/commit/74564e9))
* Updated README. Added electron.bmp file for windows builds. Minor improvements in how node modules a ([6b6f454](https://github.com/deforay/intelis-interfacing/commit/6b6f454))
* Updated some dependencies ([51fca82](https://github.com/deforay/intelis-interfacing/commit/51fca82))
* updated test_type for roche 5800 ([679cb3e](https://github.com/deforay/intelis-interfacing/commit/679cb3e))
* Version 1.1.5 ([bd3c784](https://github.com/deforay/intelis-interfacing/commit/bd3c784))
* Version 2.0.1 ([dbffc92](https://github.com/deforay/intelis-interfacing/commit/dbffc92))
* Version 2.0.4 ([f81646d](https://github.com/deforay/intelis-interfacing/commit/f81646d))
* Version 2.0.7 ([adfdec0](https://github.com/deforay/intelis-interfacing/commit/adfdec0))
* Version 2.1.0 ([939e4dc](https://github.com/deforay/intelis-interfacing/commit/939e4dc))
* Version 2.1.0 ([17ede89](https://github.com/deforay/intelis-interfacing/commit/17ede89))
* Version 2.1.1 ([78d8675](https://github.com/deforay/intelis-interfacing/commit/78d8675))
* Version 2.1.2 ([8d6869d](https://github.com/deforay/intelis-interfacing/commit/8d6869d))
* Version 2.1.2 ([8a8c373](https://github.com/deforay/intelis-interfacing/commit/8a8c373))
* Version 2.1.4 ([75eaaf2](https://github.com/deforay/intelis-interfacing/commit/75eaaf2))
* Version 2.1.6 ([50a9192](https://github.com/deforay/intelis-interfacing/commit/50a9192))
* Version 2.1.8 ([c8ff8e5](https://github.com/deforay/intelis-interfacing/commit/c8ff8e5))
* Version 2.1.9 ([0b65a93](https://github.com/deforay/intelis-interfacing/commit/0b65a93))
* Version 2.2.0 ([f35bdc7](https://github.com/deforay/intelis-interfacing/commit/f35bdc7))
* Version 2.2.1 ([ff44c79](https://github.com/deforay/intelis-interfacing/commit/ff44c79))
* Version 2.2.2 ([e292c99](https://github.com/deforay/intelis-interfacing/commit/e292c99))
* Version 2.2.3 ([13d3aaf](https://github.com/deforay/intelis-interfacing/commit/13d3aaf))
* Version 2.2.4 ([4205f4b](https://github.com/deforay/intelis-interfacing/commit/4205f4b))
* Version 2.2.6 ([46ad02f](https://github.com/deforay/intelis-interfacing/commit/46ad02f))
* Version 2.2.7 ([8ca3b89](https://github.com/deforay/intelis-interfacing/commit/8ca3b89))
* Version 2.2.8 ([c84a3eb](https://github.com/deforay/intelis-interfacing/commit/c84a3eb))
* version 2.2.9 ([8fca0b9](https://github.com/deforay/intelis-interfacing/commit/8fca0b9))
* Version 2.3.0 ([6dd3b27](https://github.com/deforay/intelis-interfacing/commit/6dd3b27))
* Version 2.3.0 ([f11129f](https://github.com/deforay/intelis-interfacing/commit/f11129f))
* Version 2.3.0 ([e627f29](https://github.com/deforay/intelis-interfacing/commit/e627f29))
* Version 2.3.2 ([ab32142](https://github.com/deforay/intelis-interfacing/commit/ab32142))
* Version 2.3.4 ([b294079](https://github.com/deforay/intelis-interfacing/commit/b294079))
* Version 2.3.5 ([e1b0735](https://github.com/deforay/intelis-interfacing/commit/e1b0735))
* Version 3.0.0 ([b33a282](https://github.com/deforay/intelis-interfacing/commit/b33a282))
* Version 3.1.0 - moved to mysql2 and improved TCP service ([0d9c816](https://github.com/deforay/intelis-interfacing/commit/0d9c816))
* Version 3.1.2 ([dd6f227](https://github.com/deforay/intelis-interfacing/commit/dd6f227))
* Version 3.1.4 ([7de6da3](https://github.com/deforay/intelis-interfacing/commit/7de6da3))
* WIP - Making the tool to handle multiple machines simultaneously ([225f26d](https://github.com/deforay/intelis-interfacing/commit/225f26d))
* WIP - Making the tool to handle multiple machines simultaneously ([af1a3eb](https://github.com/deforay/intelis-interfacing/commit/af1a3eb))
* WIP - Making the tool to handle multiple machines simultaneously ([eafa435](https://github.com/deforay/intelis-interfacing/commit/eafa435))
* WIP - Upgraded Version ([bec18ab](https://github.com/deforay/intelis-interfacing/commit/bec18ab))

## 1.1.0 (2019-08-21)

* Added auto launch ([71d386e](https://github.com/deforay/intelis-interfacing/commit/71d386e))
* Added case to handle responses with no R record ([8e07bf1](https://github.com/deforay/intelis-interfacing/commit/8e07bf1))
* added code to add \r to hl7 message ([34cc5dc](https://github.com/deforay/intelis-interfacing/commit/34cc5dc))
* Added electron-rebuild ([901f012](https://github.com/deforay/intelis-interfacing/commit/901f012))
* Added footer ([db7da03](https://github.com/deforay/intelis-interfacing/commit/db7da03))
* Added functionality to save Raw Data into db. Also added functionality to show last 20 orders on the ([0362783](https://github.com/deforay/intelis-interfacing/commit/0362783))
* Added HL7 ACK ([96f4720](https://github.com/deforay/intelis-interfacing/commit/96f4720))
* Added HL7 ACK - added date ([599d722](https://github.com/deforay/intelis-interfacing/commit/599d722))
* Added HL7 ACK - added date ([70362e3](https://github.com/deforay/intelis-interfacing/commit/70362e3))
* Added livelog ([16ce088](https://github.com/deforay/intelis-interfacing/commit/16ce088))
* Added Livelog and few small fixes ([9acfe56](https://github.com/deforay/intelis-interfacing/commit/9acfe56))
* Added logic to stop trying after connection fails a few times ([e439978](https://github.com/deforay/intelis-interfacing/commit/e439978))
* Added machine connection status on Dashboard page ([da36c33](https://github.com/deforay/intelis-interfacing/commit/da36c33))
* Added MySQL Connection checking functionality on Settings page ([d0d8b5c](https://github.com/deforay/intelis-interfacing/commit/d0d8b5c))
* Added Roche Format in settings (hl7 or ASTM) ([2c0d5af](https://github.com/deforay/intelis-interfacing/commit/2c0d5af))
* Added SerialPort to test RS232 ([84cfea1](https://github.com/deforay/intelis-interfacing/commit/84cfea1))
* Added some console.log to check the flow of response from machine ([9efae3d](https://github.com/deforay/intelis-interfacing/commit/9efae3d))
* Added Stop button while trying to connect ([fe4bfd0](https://github.com/deforay/intelis-interfacing/commit/fe4bfd0))
* Added Stop button while trying to connect ([fe76b45](https://github.com/deforay/intelis-interfacing/commit/fe76b45))
* Added TCP Server ([0272feb](https://github.com/deforay/intelis-interfacing/commit/0272feb))
* Added timer to insert data after a certain delay ([d1f2645](https://github.com/deforay/intelis-interfacing/commit/d1f2645))
* App can only run once at a time ([ee536d7](https://github.com/deforay/intelis-interfacing/commit/ee536d7))
* ASTM code rewritten. Minor bugfixes ([93d2cea](https://github.com/deforay/intelis-interfacing/commit/93d2cea))
* Changed DB cols ([f2f3295](https://github.com/deforay/intelis-interfacing/commit/f2f3295))
* Checking HL7 message format ([6ec3929](https://github.com/deforay/intelis-interfacing/commit/6ec3929))
* Cobas 6800/8800 - HL7 data parsed and saved into db ([f4a0c70](https://github.com/deforay/intelis-interfacing/commit/f4a0c70))
* Disabled Autolauncher temporarily ([3d597a9](https://github.com/deforay/intelis-interfacing/commit/3d597a9))
* Enabled AutoLaunch ([bf91374](https://github.com/deforay/intelis-interfacing/commit/bf91374))
* Enabled webtools to appear always ([dabab7d](https://github.com/deforay/intelis-interfacing/commit/dabab7d))
* Fixed closeConnection ([7ba8596](https://github.com/deforay/intelis-interfacing/commit/7ba8596))
* Fixed closeConnection ([9483b90](https://github.com/deforay/intelis-interfacing/commit/9483b90))
* Fixed fetch recent orders alert ([b24467a](https://github.com/deforay/intelis-interfacing/commit/b24467a))
* Fixed fetch recent orders alert ([f792de6](https://github.com/deforay/intelis-interfacing/commit/f792de6))
* Fixed query and process roche client data ([d0f1607](https://github.com/deforay/intelis-interfacing/commit/d0f1607))
* Fixed raw data saving issue ([1ab63e0](https://github.com/deforay/intelis-interfacing/commit/1ab63e0))
* Initial Commit ([195e689](https://github.com/deforay/intelis-interfacing/commit/195e689))
* minor change in HL7 ACK format ([70c4ae4](https://github.com/deforay/intelis-interfacing/commit/70c4ae4))
* Minor changes in closeConnection and reconnect functions ([afaa542](https://github.com/deforay/intelis-interfacing/commit/afaa542))
* Minor changes in closeConnection and reconnect functions ([b0a2c40](https://github.com/deforay/intelis-interfacing/commit/b0a2c40))
* Minor changes in closeConnection and reconnect functions ([1bcf3eb](https://github.com/deforay/intelis-interfacing/commit/1bcf3eb))
* Minor issue fixed in Order parsing ([7e91aa6](https://github.com/deforay/intelis-interfacing/commit/7e91aa6))
* Minor issue fixed in settings component ([fcd84cc](https://github.com/deforay/intelis-interfacing/commit/fcd84cc))
* Minor issues fixed ([d323a6b](https://github.com/deforay/intelis-interfacing/commit/d323a6b))
* Minor syntax error fixed on Dashboard ([d53778b](https://github.com/deforay/intelis-interfacing/commit/d53778b))
* Modified Readme ([e8b465f](https://github.com/deforay/intelis-interfacing/commit/e8b465f))
* Modified to handle Abbott responses too ([12f2554](https://github.com/deforay/intelis-interfacing/commit/12f2554))
* README.md edited ([653c708](https://github.com/deforay/intelis-interfacing/commit/653c708))
* Reconnect button disable/enable added ([f5ea164](https://github.com/deforay/intelis-interfacing/commit/f5ea164))
* Removed serial port code for now ([69e3719](https://github.com/deforay/intelis-interfacing/commit/69e3719))
* Removed server on error - testing ([345f021](https://github.com/deforay/intelis-interfacing/commit/345f021))
* Removed the footer ([f37c08c](https://github.com/deforay/intelis-interfacing/commit/f37c08c))
* Removed unnecessary files ([9896c0c](https://github.com/deforay/intelis-interfacing/commit/9896c0c))
* Trying Server Socket write to stream ([e70c83c](https://github.com/deforay/intelis-interfacing/commit/e70c83c))
* UI changes. Some connection related changes for Roche ([ac7aece](https://github.com/deforay/intelis-interfacing/commit/ac7aece))
* Updated code to insert the result into db ([e5776ef](https://github.com/deforay/intelis-interfacing/commit/e5776ef))
* Updated package.json ([4a10b9f](https://github.com/deforay/intelis-interfacing/commit/4a10b9f))
* Version 0.2.0 ([9809d4a](https://github.com/deforay/intelis-interfacing/commit/9809d4a))
* Version 0.5 ([50374a7](https://github.com/deforay/intelis-interfacing/commit/50374a7))
* Version 1.1.0 ([e74ec91](https://github.com/deforay/intelis-interfacing/commit/e74ec91))
