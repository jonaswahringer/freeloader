import CoreGraphics
import Foundation

// Fixture book one: prose-heavy trade non-fiction. Text and plates, light on
// diagrams, so the importer gets a long unbroken run of body type to chew on.

enum Tidewater {
    static let doc = Doc(
        title: "Tidewater",
        author: "Marian Auslander",
        subtitle: "Wrenmouth, the Sea, and the Ledgers That Watched It Come",
        fileName: "01-tidewater-literary",
        theme: .literary,
        coverArt: .plate(seed: 20260729, mood: .coast),
        chapters: [chapterOne, chapterTwo, chapterThree, chapterFour, chapterFive]
    )

    // MARK: - One

    static let chapterOne = Chapter(
        title: "Chapter One: The Line at Kell's Wharf",
        runningTitle: "The Line at Kell's Wharf",
        blocks: [
            .epigraph("The sea does not rise against a town. It rises, and a town happens to be standing there.",
                      attribution: "Alma Pryor, tide clerk, observation book 14 (1937)"),

            .paragraph("The bollard at the head of Kell's Wharf is a squat granite post, waist-high, its northern face scarred by a century and a half of hawser burn. Someone in the spring of 1884 cut a horizontal line into it with a cold chisel and struck the year beneath in numerals two inches tall. The line meant nothing grand. It was a working convenience, the height the harbourmaster wanted when he needed to know whether the lighters could come alongside at half tide.[^The chisel work is usually credited to Ezra Doane, borough mason, though the only contemporary mention is an invoice for \"cutting and colouring one mark, wharf head, 2s 6d.\" See *Wrenmouth Borough Disbursements*, 1884, f. 61.] It is now the most litigated measurement in Ossipaug County, reproduced in three doctoral theses, in a state supreme court opinion, and on a laminated card taped inside the door of the fire station.",
                       dropCap: true),

            .paragraph("Wrenmouth sits where the Marle River loses its argument with the Atlantic and spreads into the shallow bight the charts still call Sable Reach. There is no cliff anywhere in the borough. The town stands on a wedge of glacial outwash topped by two hundred years of dumped ballast, and its highest natural ground, the knoll behind the Congregational church, reaches eleven feet six inches above mean high water. Everything else is lower. In 1884 that was not a defect but the entire commercial argument for the place: you could roll a hogshead from a schooner's deck to a warehouse floor without once lifting it."),

            .heading(level: 1, text: "A Town Built at the Height of Its Cargo"),

            .paragraph("The men who laid out the streets were not careless, and it does no good to read them as fools who failed to look at the water. They were solving the problem in front of them, and the problem in front of them was weight. Salt cod, rock salt, coal, barrel staves, lime: every commodity that made Wrenmouth solvent between 1790 and 1930 was heavy, cheap by the ton, and ruinous to lift. A quay set low is a quay you can work. The whole grammar of the town---the shallow ramps, the sunken warehouse floors, the doorsills cut only two courses above the cobbles---is the grammar of a place that wanted the sea close and had no reason yet to want it far.",
                       indent: false),

            .paragraph("What changed was not the ambition but the arithmetic. Between the first tide book in 1874 and the last full year of borough readings in 1961, mean high water at Kell's Wharf rose by roughly nine and a half inches. That is a number nobody can feel. Spread across eighty-seven years it amounts to a tenth of an inch each spring, which is less than the granite itself weathers, and less than the daily error of a man reading a painted staff in bad light. The town did not experience nine and a half inches. It experienced a Tuesday in October when the water came up through the drains on Fell Street and stood four inches deep in the post office, on a day with no wind to speak of."),

            .figure(.plate(seed: 41207, mood: .dawn), number: "Plate I",
                    caption: "Kell's Wharf at first light, looking north toward the fish house, c. 1911. The bollard is the pale post at left; the chiselled line sits just above the photographer's waterline. Photographer unknown; glass negative, Ossipaug County Archive."),

            .paragraph("I first went to Wrenmouth in the autumn of 2016 to write eight hundred words about a fishing town for a magazine that folded before the piece ran. I stayed four days. On the third afternoon a woman named Ruth Vantry, then eighty-one, walked me down Water Street and pointed out, house by house, which doorsteps had been raised and by how much, the way another person might point out which trees had been planted by whom. Her own step had gone up twice, once in 1963 and once in 1994, a total of fourteen inches.[^Vantry died in February 2021. The house on Water Street was sold that autumn and the step was raised a third time, five inches, by the new owner, who told me he had no idea it had ever been raised before and had assumed the odd proportions of the doorway were an eccentricity of the original builder.] She spoke of it without heat. It was maintenance, she said, like a roof."),

            .heading(level: 2, text: "A Convenience, Then a Proof"),

            .paragraph("A mark cut for the convenience of unloading became, quite by accident, the only continuous physical datum on this stretch of coast older than the federal survey. That accident is the reason this book exists. Wrenmouth is not remarkable for drowning; a hundred towns on this shore are doing the same thing at approximately the same rate, and most of them are doing it faster. Wrenmouth is remarkable because somebody wrote it down. For forty-two consecutive years, twice daily, in a hand that begins upright and ends sloped hard to the right, the town's tide clerk recorded what the water did.",
                       indent: false),

            .quote("The Commission will observe that the mark upon the wharf head, though set for no scientific purpose whatever, has now outlasted three of the Commission's own benchmarks, two of which have been carried away and one of which is beneath a coal shed. I would urge that it be preserved and, if practicable, that a second be cut higher up the same stone against the day the first is not useful.",
                   attribution: "Silas Kell, harbourmaster, to the Wrenmouth Harbour Commission, 3 April 1897"),

            .paragraph("The Commission declined the second mark. It cost money and, more to the point, it implied something the Commission had no wish to imply on paper in the year it was raising a bond for a new seawall.[^The bond, for $18,400 at four per cent, financed four hundred feet of dry-laid granite along the Fell Street frontage. It was overtopped for the first time on 4 November 1898, eleven months after completion, and the minute book records no discussion of the fact at all.] Kell cut it anyway, on his own time, four and a quarter inches above the first, and did not tell them. It went unremarked for fifty-four years, until a surveyor from the county office found two lines where the file said there was one and spent an irritable fortnight trying to work out which was the real one."),

            .callout(label: "A Note on Sources",
                     body: "The Wrenmouth material is scattered across four repositories and one private garage. Where a document survives in more than one copy I have cited the earliest, which is not always the most legible. Tide readings before 1911 are given as recorded, in feet and inches above the wharf mark; readings after 1929 have been converted from the borough datum, which sits 1.83 feet below the mark, and which the Commission adopted without ever writing down why. All conversions are mine, and any error in them is mine as well."),

            .rule,

            .paragraph("The archive that documents the drowning of Wrenmouth is itself a casualty of it, which is the kind of symmetry a writer distrusts on principle and then has to report anyway. Ninety-one boxes of borough paper spent twenty-seven years in the basement of the old Custom House, forty feet from the harbour and two feet below the street. What survives of it survives because a librarian with a bad hip and a borrowed hand truck made eleven trips up a flight of stairs on the night of 13 October 2019, and because she started with the oldest boxes rather than the nearest."),

            .bullets([
                "Series 1: Tide observation books, 1874--1961. Forty-four volumes, of which thirty-eight are complete and two are water-damaged past production.",
                "Series 2: Harbour Commission minutes and correspondence, 1861--1974. The richest series and the least used.",
                "Series 3: Seawall and dredging files, 1896--1958. Includes the contractor's day-books for the 1897 wall.",
                "Series 4: Photographs, glass and film, c. 1888--1970. Roughly 1,400 images, fewer than a third of them identified.",
                "Series 5: Oral history transcripts, 1978--1981, from a bicentennial project that ran out of money after fifty-one interviews.",
            ]),

            .space(10),

            .paragraph("Fifty-one interviews is not many. Set beside the tide books, though, they do something the tide books cannot: they give the water a household. A reading of 10.4 feet on 26 September 1934 tells you the height of the sea. Ada Loewe, interviewed in her kitchen on Brine Street in March 1979, tells you that the piano floated, that it turned a slow half circle in the parlour, and that it came to rest against the door so that her father had to go out through a window to fetch help. Both are true. Only one of them is remembered."),
        ])

    // MARK: - Two

    static let chapterTwo = Chapter(
        title: "Chapter Two: The Ledger Keepers",
        runningTitle: "The Ledger Keepers",
        blocks: [
            .epigraph("Fine and clear. Nothing to report. Water in the fish house to the second course, which is nothing to report.",
                      attribution: "Observation book 9, entry for 18 August 1929"),

            .paragraph("Alma Pryor was twenty-six when the Harbour Commission appointed her tide clerk in February 1911, at a salary of ninety dollars a year and the use of the office stove. She had no training in anything the appointment required. Her qualification, according to the minute that records it, was that she lived nearest---a house on Dock Street, sixty yards from the staff gauge, close enough that she could take the morning reading in her coat and slippers and be back before the kettle went off the boil. The Commission thought it was hiring convenience. It got, instead, the most disciplined observer this coast has ever had.",
                       dropCap: true),

            .paragraph("The work itself was tedious in a way that is difficult to convey. Twice a day, at the predicted high and the predicted low, she walked to the gauge, waited out the slack, read the painted staff to the nearest half inch, and wrote the figure in a ruled book along with the hour, the barometer, the wind by compass point and estimated force, and a line of weather in plain words. Then she went home. She did this in November sleet and in August heat, through two influenza seasons, through the death of her mother and the long illness of her brother, and through a fortnight in 1923 when the office roof was off and the books lived in her kitchen under an oilcloth."),

            .heading(level: 1, text: "Forty-Two Years of Half Inches"),

            .paragraph("There is a particular kind of attention that produces good data, and it is not enthusiasm. Enthusiasm reads the gauge when something interesting is happening. Pryor read it when nothing was, which is why her books are usable and why almost no other borough series on this coast is. Of her 30,660 scheduled observations between 1911 and 1953, she missed 214---seven-tenths of one per cent---and for 189 of those she wrote a reason in the margin.[^The missing 25 fall in two clusters: eleven days in March 1919, and fourteen in the winter of 1944--45. The first is influenza in her household. The second has never been explained, though her nephew's war service ended in January 1945 and the family has always assumed a connection.]",
                       indent: false),

            .paragraph("She also did something no procedure told her to do. When the reading was unusual she wrote a second line beneath it, in a smaller hand, describing what the water had done rather than how high it stood---where it came in, how fast, whether it smelled of the marsh or of the sea, which doorsteps it reached. The Commission never asked for this and, so far as the correspondence shows, never noticed it. Modern hydrologists have reconstructed inundation extents for nine historical floods almost entirely from those small second lines."),

            .quote("The water did not come over the wall this morning. It came up in the middle of Dock Street, out of the road itself, as if it had been let in from below, and stood there quiet for the better part of an hour before it went back the same way. There was no sea running. I have not seen this before and do not know what to call it.",
                   attribution: "Alma Pryor, observation book 12, 4 October 1931"),

            .paragraph("What she was describing, and had no name for, is the failure mode that now defines the town's future. A seawall stops water travelling sideways. It does nothing whatever about water travelling upward through a bed of ballast and gravel that is, hydraulically speaking, a sponge connected to the ocean. Wrenmouth's streets flood from underneath on calm days. That entry of 4 October 1931 is the earliest unambiguous account of the phenomenon anywhere on this coast, and it was written by a woman who thought she was failing to do her job properly because she could not classify what she saw."),

            .heading(level: 2, text: "The Rule of the Wet Thumb"),

            .paragraph("Pryor's method survives in a single sheet of instructions she wrote out in 1948 for her intended successor, a young man named Peter Voss who took the job for five months and then left for the merchant marine. It is the only description we have of how the readings were actually made, as opposed to how the Commission imagined they were made.",
                       indent: false),

            .numbered([
                "Leave for the gauge a quarter hour before the predicted turn, whatever the almanac says the weather will do.",
                "Stand on the third plank from the ladder, not the second. The second sits a half inch proud and will cost you the reading.",
                "Watch the staff for the space of twenty breaths. Take the mean of the highest and lowest wash, not the highest alone.",
                "Wet the thumb and hold it up before writing the wind. A guess made warm indoors is worth nothing.",
                "Write in the book at the gauge, in pencil, and ink it at the office the same day. A figure carried home in the head is a figure invented.",
                "If you did not go, write that you did not go, and why. Do not leave a blank and do not fill it in after.",
            ]),

            .paragraph("Rule six is the whole of her. It is also, in miniature, the ethical position that makes an archive worth having: the admission is part of the record, and the gap must look like a gap. Voss, in his five months, left eleven blanks and filled in four of them later from memory. You can see it in the ink, which is a different black, and in the figures themselves, which are suspiciously round.[^Voss's readings for 12--16 June 1948 are all given to the nearest whole foot, in a series where the modal precision is a half inch. They are excluded from every reconstruction I am aware of, including my own.]"),

            .figure(.timeline(events: [
                ("1874", "Harbour Commission opens the first tide book"),
                ("1897", "Four hundred feet of dry-laid granite seawall"),
                ("1911", "Alma Pryor appointed tide clerk"),
                ("1934", "The Michaelmas flood breaches the wall at Fell Street"),
                ("1953", "Pryor retires; readings pass to the coastguard station"),
                ("1961", "Tide Office closed; ninety-one boxes go to the Custom House"),
                ("1988", "Collection deposited with the Ossipaug County Archive"),
                ("2019", "October flood; the archive is carried inland overnight"),
            ]), number: "Figure 2.1",
                caption: "A century and a half of Wrenmouth's water, as the borough's own paper records it. Note that the two events the town remembers best, 1934 and 2019, are the two that damaged the record of everything else."),

            .paragraph("The Tide Office itself was a room, not a building: twelve feet by fourteen, on the landward end of the fish house, with a coal stove, a barometer screwed to the wall stud, and a shelf that eventually held all forty-four volumes. Photographs show a rag rug, a kettle, and a chair with a cushion tied to it. Pryor kept a hyacinth on the sill in winter. When the office closed in 1961 the barometer went to the coastguard, the stove went for scrap, and the shelf went out with the wall it was fixed to."),

            .heading(level: 2, text: "What They Sang About It"),

            .paragraph("The Congregational hymnal printed at Wrenmouth in 1902 includes four hymns not found in any other American collection, all of them local compositions, all of them about water. The best of them is attributed to a Sarah Loewe, of whom nothing further is known, and it was still being sung at funerals within living memory.[^*The Wrenmouth Selection*, printed by subscription at the office of the Ossipaug Advertiser, 1902. Two copies are known. The hymn is number 87 and is headed only \"For a burying at the water side, S. L.\"] The town knew what it was living on top of long before anyone measured it.",
                       indent: false),

            .verse([
                "O Thou that set the bound of sea",
                "  and bade the proud wave stay,",
                "Remember them that keep the quay",
                "  and them that watch the bay.",
                "",
                "For we have built upon the sand",
                "  and called the building good,",
                "And Thou hast held it by the hand",
                "  these hundred years of flood.",
            ]),

            .paragraph("Pryor retired in September 1953, at sixty-eight, and lived another nineteen years in the Dock Street house. She gave two interviews, both to the local paper, both short, and in each she declined to say anything about the sea rising. Asked directly in 1968 whether the water was higher than when she started, she said that the water was where it was, and that it was not her place to say what it meant. Her books had already said it, to the half inch, thirty thousand times."),

            .pageBreak,
        ])

    // MARK: - Three

    static let chapterThree = Chapter(
        title: "Chapter Three: Eleven Floods and a Habit of Forgetting",
        runningTitle: "Eleven Floods",
        blocks: [
            .epigraph("A town will remember a flood for as long as the people who were carried out of it are alive, and one generation after that, and then it will remember a date.",
                      attribution: "Hollis Vantry, oral history transcript 31 (1979)"),

            .paragraph("Ask in Wrenmouth about the floods and you will be told about three. There is Michaelmas, meaning 26 September 1934, when the wall went at Fell Street and a boy named Coles drowned in a cellar. There is Sixty-Two, meaning the March northeaster that took out the packing plant and finished the fishery. And there is October, meaning 2019, which is recent enough that people still date other things from it. The tide books record eleven inundations of comparable severity. The eight that nobody mentions are not smaller. They are simply the ones that killed no one and closed no business, which turns out to be the entire criterion by which a town decides what happened to it.",
                       dropCap: true),

            .heading(level: 1, text: "The Record, Such As It Is"),

            .paragraph("The table below gives the eight best-documented events, with peak height above the 1929 borough datum and the wind at peak as recorded at the gauge. I have set them out this way because the pattern is easier to see than to argue: the water is going up and the wind is coming down. The 1898 flood needed a fifty-four knot easterly to reach 9.2 feet. The 2019 flood reached 12.3 feet on a thirty-one knot breeze that would not have taken a hat off in 1898.",
                       indent: false),

            .table(Table(number: "Table 3.1",
                         caption: "Recorded inundations at Kell's Wharf, 1898--2019. Heights above borough datum; wind by compass point and knots at the observed peak. Sources: Wrenmouth tide observation books 1--44, and, after 1961, the Sable Reach coastguard log.",
                         headers: ["Date", "Peak (ft)", "Wind at peak", "Streets under water"],
                         rows: [
                            ["4 Nov 1898", "9.2", "ENE 54 kn", "Water, Dock, Fell"],
                            ["12 Feb 1911", "8.7", "NE 47 kn", "Water, Dock"],
                            ["26 Sep 1934", "10.4", "ESE 61 kn", "Water, Dock, Fell, Brine"],
                            ["31 Oct 1948", "9.8", "NE 52 kn", "Water, Dock, Fell"],
                            ["7 Mar 1962", "11.1", "ENE 58 kn", "All below Church Street"],
                            ["19 Jan 1987", "10.9", "NNE 49 kn", "All below Church Street"],
                            ["3 Dec 2003", "11.6", "E 44 kn", "All below Church Street; Marle Road"],
                            ["14 Oct 2019", "12.3", "SE 31 kn", "All below Union Street"],
                         ])),

            .paragraph("It is tempting, faced with a column of figures like that, to feel the argument has been made and the reader may go home. It has not. A table of eight rows across a hundred and twenty-one years is a very thin thing, built on instruments of varying quality read by observers of varying diligence, converted between two datums by a formula the borough never justified.[^The conversion of 1.83 feet appears first in a Commission minute of 11 May 1929 and is stated, not derived. Two subsequent surveys give 1.79 and 1.86. I use 1.83 throughout for consistency with the published literature, while noting that the whole series carries an uncertainty of roughly an inch that nobody can now remove.] What the table does honestly is this: it shows that the threshold has moved. The sea no longer needs a storm."),

            .figure(.plate(seed: 88431, mood: .storm), number: "Plate II",
                    caption: "Fell Street on the morning after the Michaelmas flood, 27 September 1934. The dark line across the storefronts at chest height is not shadow but silt. The breach in the 1897 wall is visible at the top of the frame as an interruption in the granite coping."),

            .heading(level: 2, text: "What a Number Leaves Out"),

            .paragraph("Michaelmas is the flood the town owns, and the reason is a boy. Elias Coles was fourteen. He had gone down the outside steps into the Doanes' cellar to shift a hundredweight of seed potatoes off the floor, which was a sensible errand undertaken at what everyone afterward agreed was a sensible time, an hour and a half before the peak. The water did not come over the wall to reach him. It came up through the cellar floor, the way Pryor had described three years earlier and had no name for, and it came up fast enough that the door at the top of the steps was jammed shut by the pressure before he got to it.[^The Doane cellar was filled and capped in 1936 and the house above it demolished in 1971. The site is now the eastern third of the fire station apron, which is where the laminated card mentioned in the first chapter hangs, forty feet from where the boy died, for reasons nobody at the station has ever connected.]",
                       indent: false),

            .paragraph("The inquest sat for two days and returned a finding of accidental death. What is striking in the transcript is not the verdict but the vocabulary: witness after witness reaches for a way to describe water arriving from below and cannot find one. The coroner asks a fisherman named Teague whether the sea had broken through, and Teague says no, that the sea was still outside where it belonged, and that this was something else and he could not say what."),

            .quote("They keep asking me did the wall break. The wall broke, yes, but that was after, and it was up Fell Street way, and it had nothing to do with the boy at all. The water that took that boy came out of the ground. I have said this four times now and each time they write down that the wall broke.",
                   attribution: "Amos Teague, testimony to the inquest, 29 September 1934"),

            .paragraph("Teague was right and the record is wrong, and the record is wrong in a way that has cost the town about ninety years. Every remedy Wrenmouth has attempted since 1934 has been a wall: higher granite in 1938, a concrete cap in 1963, sheet piling along the Marle frontage in 1991, and a tidal gate on the culvert at Brine Street that was completed in 2008 and has never once been the thing that failed.[^Total borough expenditure on coastal defence, 1935--2020, is roughly $14.1 million in 2020 dollars, against about $2.6 million of documented flood losses in the same period. The comparison is unfair to the engineers, since the losses are lower partly because the works exist, and I offer it only to show the scale of what was spent on the sideways problem.] All of it is sound engineering aimed at a problem the town does not primarily have."),

            .figure(.barChart(title: "Days per year with water above the Kell's Wharf mark",
                              unit: "days",
                              values: [("1900s", 1.2), ("1920s", 2.0), ("1940s", 3.4),
                                       ("1960s", 6.1), ("1980s", 11.5), ("2000s", 24.8),
                                       ("2020s", 41.0)]),
                    number: "Figure 3.2",
                    caption: "Decadal mean of days on which observed high water reached or exceeded the 1884 mark. Values to 1961 are from the borough tide books; thereafter from the coastguard log and, from 2004, the automatic gauge at Sable Reach. The 2020s figure is a partial-decade mean and will almost certainly rise."),

            .paragraph("Forty-one days a year is not a flood. It is a schedule. The chandlery on Water Street now keeps a laminated card by the till giving the dates for the coming month on which the owner expects to move stock off the bottom shelf, and she does it the way a shopkeeper anywhere else consults a delivery calendar, without drama and without much comment. This is what adaptation actually looks like at the household scale. It is not heroic and it does not photograph well."),

            .callout(label: "On the Datum",
                     body: "Every height in this book is referred to the Wrenmouth borough datum of 1929 unless stated otherwise. That datum is a local fiction: a horizontal plane fixed 1.83 feet below the 1884 chisel mark, adopted by a Commission that wanted round numbers for a bond prospectus. It has no relationship to any national vertical datum and cannot be reconciled with one to better than about two inches. I have kept it anyway, because every surviving Wrenmouth document uses it, and because a book that silently reharmonised a century of local paper into modern units would be tidier and less true."),

            .space(8),

            .paragraph("The eight forgotten floods are listed in the appendix to this volume, with the tide book entry for each transcribed in full. They took no lives. They ruined perhaps four hundred thousand dollars of goods in aggregate, in money of the day, and they taught the town a habit that is now so deep it reads as temperament: you put things on shelves, you raise the step when you can afford to, and you do not discuss it, because discussing it is what people do who are thinking of leaving."),
        ])

    // MARK: - Four

    static let chapterFour = Chapter(
        title: "Chapter Four: A Vocabulary of Going Under",
        runningTitle: "A Vocabulary of Going Under",
        blocks: [
            .epigraph("We had words for it before we had figures. The figures came down from the capital in a folder.",
                      attribution: "Ruth Vantry, in conversation, October 2016"),

            .paragraph("A language tells you what a place has had to think about often. Wrenmouth has nine words for kinds of water that are not weather, and it has them because for two hundred years the difference between one kind and another decided whether a family's winter stores were worth anything in March. None of the nine appears in the tide books. Pryor, who used them daily in speech, wrote standard English in the ruled columns, because the ruled columns were the Commission's and the Commission was from the county seat.",
                       dropCap: true),

            .heading(level: 1, text: "Words for Water That Is Not Weather"),

            .paragraph("The list that follows is drawn from the 1979--81 oral histories, checked where possible against usage in private letters and in the two surviving Wrenmouth account books.[^A useful control is the ledger of Fennel and Ochs, ship chandlers, 1888--1934, which survives complete in private hands and in which four of the nine terms appear in ordinary commercial context. See *Ossipaug Historical Review* 44 (2011), pp. 3--29, where I have printed the relevant leaves.] I have given the sense the speakers gave rather than a lexicographer's gloss, and where the informants disagreed with one another I have said so instead of choosing. Two of the nine were still in active use among people under forty when I last asked, in 2023, and one of those two had acquired a second meaning nobody over seventy recognised.",
                       indent: false),

            .definitions([
                ("blue tide", "A flood arriving on a clear day, with no wind and no rain to account for it. Universally attested and universally disliked; several informants regarded a blue tide as worse luck than a storm, on the grounds that a storm at least gives notice."),
                ("the drain-back", "The hour or two after the peak, when water leaves the streets downward through the same joints and drains it entered by. Considered the dangerous part by anyone who worked in cellars."),
                ("greening", "The pale bloom of algae up a wall or a piling, marking the height the water habitually reaches. A house is said to be greening when the stain has climbed above the doorsill."),
                ("kell", "A raised granite sill laid across a doorway to keep it dry. The wharf takes its name from the family rather than the sill, but the coincidence is old and the town has always enjoyed it."),
                ("marsh money", "Compensation, formal or informal, for land that has become tidal. First recorded in the 1911 correspondence and still current, now usually said with irony."),
                ("the sweet line", "The highest contour on a property at which a shallow well still draws fresh water. In 1911 the sweet line at Wrenmouth ran along Dock Street; it now runs three streets inland, above Church."),
                ("wrack week", "The week after a serious flood, spent clearing the tide's leavings: weed, timber, mud, and whatever came out of other people's sheds."),
                ("to shelf up", "To move household goods to a higher storage level in anticipation. A verb, and the most used of all nine."),
                ("going under", "Not drowning. Said of a house, a street, or the town: the long process of becoming a place where water is normal."),
            ]),

            .paragraph("It is the last of these that gave this book its chapter title and gave me, eventually, its argument. Going under in Wrenmouth is not an event with a date. It is a condition a place enters gradually and can inhabit for a very long time, and the people inside it are not victims in any posture a photograph can catch. They are shelving up, twice a month, on a schedule, and going to work."),

            .figure(.plate(seed: 60915, mood: .dusk), number: "Plate III",
                    caption: "Dock Street at the top of a spring tide, November 2017. The water is nine inches deep at the crown of the road and there is no wind. Two of the four ground-floor businesses visible here have since moved to the Church Street end; the third closed; the fourth raised its floor eleven inches in 2021."),

            .heading(level: 2, text: "Two Kinds of Knowing"),

            .paragraph("Working through the oral histories alongside the tide books, what struck me was not that the two disagreed but how precisely they failed to overlap. The books know the height of every high water for eighty-seven years and know almost nothing about what any of it meant. The interviews know exactly what it meant and are unreliable about the year, the month, and frequently the decade.[^Of the fifty-one interviews, thirty-one date a specific flood. Eleven of those datings are wrong by more than two years when checked against the tide books, and three informants confidently assign the same anecdote to different floods in different parts of the same interview. This is not a criticism of the informants. It is what memory is for and what it is not for.]",
                       indent: false),

            .figure(.venn(left: "Recorded in the tide books",
                          right: "Remembered on the wharf",
                          overlap: "The nine great floods"),
                    number: "Figure 4.1",
                    caption: "The two archives of a drowning town. Everything the sea did is in the left circle; everything it cost is in the right; and the overlap, which is what history usually gets written from, is nine days out of forty-four thousand."),

            .paragraph("This is not a problem to be solved by better sources. It is the structural condition of writing about slow disasters, and it is why so much of the literature on sea level fastens onto the storms. Storms sit in the overlap. They are the part of the process that both archives can see, and so they get told and retold until the retelling becomes the shape of the thing, and a town that has been quietly losing a tenth of an inch a year for a century believes its own history to be a sequence of three bad nights."),

            .quote("My mother could tell you what she was wearing when the wall went in Sixty-Two. She could not tell you, and I asked her more than once, what year they raised the step at the back of our house, which is the thing that actually kept us dry for forty years. Nobody remembers the step. The step is just something my father did one summer.",
                   attribution: "Delia Ochs, oral history transcript 44 (1981)"),

            .paragraph("I have come to think of Delia Ochs's step as the central object of this book, and to be slightly embarrassed that it took four years to notice it. The step is adaptation. It is undramatic, individually funded, undocumented, and cumulatively enormous: a survey I commissioned in 2018 found that of 214 pre-1940 houses still standing below Church Street, 178 had raised their principal entrance at least once, at a median rise of nine inches and a median cost, inflation-adjusted, of about eleven hundred dollars.[^Survey conducted by Nella Fowkes and the author, June to August 2018, by external measurement and, where owners consented, examination of the foundation courses. The full schedule is deposited with the Ossipaug County Archive as WRN-ADD/7.]"),

            .bullets([
                "178 of 214 surveyed houses show at least one raising of the principal entrance.",
                "61 show two or more; the record is a house on Brine Street raised four times between 1901 and 2004, a cumulative twenty-nine inches.",
                "Only nine raisings appear in any borough permit record, because a doorstep was never a permitted work.",
                "Not one of the fifty-one oral history informants mentioned a raising unprompted.",
            ]),

            .callout(label: "A Note on Names",
                     body: "Wrenmouth is a small place and most of the families in this book are still in it. Where an informant is named, they consented to be named, either at the time of the 1979--81 project or, for the living, to me directly. Three interviews are quoted anonymously at the speaker's request and are identified only by transcript number. I have changed nothing else: not a date, not a figure, and not, however tempting, a sentence."),

            .figure(.plate(seed: 33780, mood: .forest), number: "Plate IV",
                    caption: "The drowned wood at Marle Point, six miles above the town. These are white pines, killed standing by salt intrusion between about 1985 and 2005; the grey trunks are the clearest visible index of the sweet line moving inland. Photograph by the author, April 2018."),

            .paragraph("Salt reaches a pine long before it reaches a doorstep, and the ghost forest at Marle Point is the reason the town's farmers understood what was happening two decades before its shopkeepers did. You cannot argue with a dead tree. It is standing where it grew, it is the size it was, and the only thing that has changed is what is in the ground beneath it."),
        ])

    // MARK: - Five

    static let chapterFive = Chapter(
        title: "Chapter Five: What the Archive Cannot Hold",
        runningTitle: "What the Archive Cannot Hold",
        blocks: [
            .epigraph("Boxes 44 to 51 are unfit for production. This entry has not been amended since 1989 and will not be.",
                      attribution: "Ossipaug County Archive, collection description WRN-TID"),

            .paragraph("Nella Fowkes was the county archivist for nineteen years and is the reason there is anything left to write from. On the evening of 13 October 2019, with the surge forecast at eleven and a half feet and rising, she drove to the Custom House at half past nine, let herself into a basement she had been arguing about since 2006, and began carrying boxes up a flight of concrete stairs on a hand truck borrowed from the hardware store. She worked alone until midnight and with four volunteers after that. The water reached the basement at ten past two.",
                       dropCap: true),

            .heading(level: 1, text: "Ninety-One Boxes, Sixty-Three Saved"),

            .paragraph("She saved sixty-three boxes. She chose them by date, oldest first, which was the correct decision and which she has described to me as the only part of the night she has never once second-guessed. What went under was Series 3 in its entirety, the seawall and dredging files, including the contractor's day-books for the 1897 wall and the whole of the 1963 concrete cap correspondence. What survived was the tide books, all forty-four, wet at the corners and dried over three weeks in a rented church hall with forty box fans and every dehumidifier in the county.",
                       indent: false),

            .paragraph("The county's catalogue record for the collection is a plain thing, six fields long, and it is the most eloquent document I encountered in five years of this work. It does not say that the archivist went in at night. It says that certain boxes are unfit for production, which is the professional formula for gone, and it says it in the same typeface as everything else."),

            .code("""
            COLLECTION   WRN-TID
            TITLE        Wrenmouth Tide Office: observation books and papers
            DATES        1874-1961 (bulk 1911-1953)
            EXTENT       63 boxes (26 linear metres); 4 rolled charts
            CREATOR      Wrenmouth Borough Harbour Commission
            ARRANGEMENT  By series, thence chronological
            CONDITION    Series 3 lost 13/10/2019. Boxes 44-51 unfit for production.
            ACCESS       Open. Series 1 vols 22, 29 by surrogate only.
            NOTE         Deposited 1988. Relocated to Ashlow store 11/2019.
            """, language: "text",
                  caption: "The finding-aid header for the Wrenmouth Tide Office collection, as it stood at my last consultation in March 2024. The CONDITION line is the only field that has been amended since deposit."),

            .paragraph("The collection now lives twenty-two miles inland, in a former dairy at Ashlow that the county fitted out with racking and a dehumidifier in 2019 and has been meaning to replace ever since. It is a good room. It is dry, it holds 18 degrees and 48 per cent without complaint, it is above every flood contour anyone has modelled, and it is entirely wrong, in a way that has nothing to do with conservation standards and that I have not been able to argue myself out of.[^Ashlow was fitted out as a temporary measure under a state emergency grant of $96,000 and was to be reviewed in 2021. The review has been deferred four times. The county's own condition report of 2023 describes the building as \"adequate, and adequate indefinitely, which is the difficulty.\"]"),

            .figure(.plate(seed: 12094, mood: .city), number: "Plate V",
                    caption: "The Ashlow store, interior, 2022. Sixty-three boxes of Wrenmouth on steel racking, twenty-two miles from the water they describe. The temperature and humidity are excellent."),

            .heading(level: 2, text: "The Distance Between a Record and Its Place"),

            .paragraph("An archive is not only its contents. It is also a location, and the location is a claim: this material belongs here, to these people, who may come and see it. For a hundred and twenty-five years the Wrenmouth tide books were in Wrenmouth, first in a twelve-by-fourteen room at the end of the fish house, then in a basement forty feet from the harbour, and a person who wanted to know what the water had done on the day their grandmother was born could walk down and be shown. That walk is now a forty-minute drive and an appointment, and in the five years since the move the register at Ashlow shows eleven visits from Wrenmouth addresses.",
                       indent: false),

            .paragraph("Eleven in five years. In the eight years before the flood, the Custom House day-book records four hundred and six.[^Custom House reader registers, 2011--2019, WRN-ADMIN/14. The comparison is imperfect: the Custom House also held the borough's deeds and probate copies, which drew traffic the tide books never did. Even discounting deed searches at the recorded rate the pre-flood figure exceeds two hundred.] The material is safer and it is less used, and the second fact is not a footnote to the first. Preservation and access were always in tension in this profession, and the sea has now resolved that tension in a particular direction on this particular collection, permanently, without anyone having decided it."),

            .quote("I did what I could carry. People say it as though it were a hard choice, and it was not a hard choice at all, it was arithmetic and a hand truck. The hard part came after, when the town asked when the boxes were coming home and I had to be the person who said they are not.",
                   attribution: "Nella Fowkes, in conversation, February 2023"),

            .rule,

            .paragraph("Wrenmouth's own plan, adopted by the select board in March 2023 after four years and two consultancies, runs to ninety pages and commits the borough to what it calls phased landward transition. Stripped of the language, it means the town will move up the hill, over roughly fifty years, house by house as each becomes uninsurable or unsellable, and the streets below Church will be let go. The plan is careful, humane, adequately funded for its first decade, and the only serious proposal anyone has made. It also contains, in an appendix, a single sentence that I think will be quoted long after the rest is forgotten."),

            .verse([
                "It is not intended that the lower town be defended",
                "beyond the point at which defence is prudent;",
                "nor that it be abandoned before that point;",
                "and the Board acknowledges that it does not know,",
                "and cannot presently discover, where that point lies.",
            ]),

            .paragraph("That is an unusually honest thing for a public body to put on paper, and it is Pryor's sixth rule, ninety years on and in a suit. Write down that you did not go, and why. Do not leave a blank and do not fill it in after. A town that can say in a formal planning document that it does not know where the line is has at least declined to invent one, which is more than the Commission managed in 1897 when it refused Silas Kell his second mark.[^Kell died in 1912 and is buried in the churchyard on the knoll, at eleven feet six inches, the highest natural ground in the borough. The stone gives his occupation as harbourmaster and, beneath it, in smaller letters, the words *he kept the marks*.]"),

            .space(12),

            .paragraph("Both marks are still on the bollard. The 1884 line is worn to a shallow trough you find with a fingertip rather than the eye, and the 1897 line above it is sharper, having spent fewer of its years being scrubbed by hawsers. At the top of an ordinary spring tide the water now stands about an inch below the upper mark, and twice a month a few people walk down to the wharf head at the turn to look at it, the way you might check a child against a doorframe. Nobody writes it down. There has been no tide clerk at Wrenmouth since 1953, and the gauge at Sable Reach reports to a server in another state every six minutes, accurately, forever, and to no one in particular."),
        ])
}
