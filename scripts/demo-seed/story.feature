# The demo's story: always the same people, events and values, told in order.
# Day 56 is the day it runs, and times are in UTC. Run it with
# scripts/demo-seed/reset.sh, which also writes docs/demo-story.md from it.
# Filaments, files, requests and plans go by their names, and "it" is the last print started.
Feature: The demo's story
  A small workshop shares two printers, their filament and their costs for eight weeks.
  Each scenario carries on from the one before, so they only run together.

  Scenario: The workshop opens
    Given it is 09:00 on day 1
    When Admin signs up for the first time
    And Admin sets the currency to US dollars and the energy price to $0.16 per kWh
    And Admin adds these users:
      | username     | name         | profile  | shares costs |
      | alice.carter | Alice Carter | Operator | yes          |
      | ben.walker   | Ben Walker   | Operator | yes          |
      | chloe.morgan | Chloe Morgan | Member   | yes          |
      | daniel.reed  | Daniel Reed  | Member   | no           |
      | emma.stone   | Emma Stone   | Viewer   | no           |
      | frank.hughes | Frank Hughes | Operator | no           |
    And Admin joins the partners who share costs
    And Admin gives Alice a library limit of 500 MB
    And Admin limits Daniel to the Kobra X
    And Admin lets Alice print without a request
    And Admin lets Ben print without a request

    Given it is 11:00 on day 1
    When Admin sets the Adventurer 5M to wait for work instead of starting with a sample print
    And Admin sets the Kobra X timelapses to one picture every 2 layers and 20 seconds long
    And Admin adds a simulated printer called "Test Bench"
    And Admin removes "Test Bench" after trying it
    Then both printers are ready
    When Admin records who owns the Adventurer 5M: Admin 50%, Alice 30% and Ben 20%
    And Admin records who owns the Kobra X: Admin 40%, Alice 30% and Ben 30%
    And Admin sets the hour meter of the Adventurer 5M to 412 hours
    And Admin sets the hour meter of the Kobra X to 96 hours

    Given it is 18:00 on day 1
    When Alice adds the profile photo "alice.jpg"
    And Chloe adds the profile photo "chloe.jpg"
    And Emma turns off notifications about printers coming back online

  Scenario: Filament and files
    Given it is 09:00 on day 2
    When Admin adds these filaments to the catalog:
      | filament           | brand            | material | per kg | color   | article     | density | nozzle | bed |
      | Snow White PLA     | Aurora Filaments | PLA      | $24.99 | #F1F0ED | AUR-PLA-001 | 1.24    | 210    | 60  |
      | Matte Pink PLA     | Aurora Filaments | PLA      | $27.99 | #EF60A3 | AUR-PLA-014 | 1.24    | 215    | 60  |
      | Ocean Blue PLA     | Aurora Filaments | PLA      | $24.99 | #1976D2 | AUR-PLA-006 | 1.24    | 210    | 60  |
      | Graphite Gray PLA+ | PolyPrint Labs   | PLA      | $25.99 | #9EA6B4 | POL-PLP-007 | 1.24    | 215    | 60  |
      | Sunset Orange PLA  | PolyPrint Labs   | PLA      | $21.99 | #E0883A | POL-PLA-003 | 1.24    | 210    | 60  |
      | Signal Red TPU 95A | PolyPrint Labs   | TPU      | $34.99 | #D32F2F | POL-TPU-001 | 1.21    | 225    | 50  |
      | Leaf Green PLA     | Voltic 3D        | PLA      | $19.99 | #43A047 | VOL-PLA-002 | 1.24    | 205    | 60  |
      | Black PETG         | Voltic 3D        | PETG     | $23.99 | #252525 | VOL-PTG-001 | 1.27    | 240    | 75  |
      | Natural ABS        | Voltic 3D        | ABS      | $22.99 | #E8DFC8 | VOL-ABS-004 | 1.04    | 245    | 100 |
      | Slate Violet PLA   | Voltic 3D        | PLA      | $20.00 | #6C6A9C | VOL-PLA-009 | 1.24    | 210    | 60  |
      | Copper Brown PLA   | Aurora Filaments | PLA      | $20.00 | #A5673F | AUR-PLA-021 | 1.24    | 210    | 60  |
      | Recycled Gray PLA  | PolyPrint Labs   | PLA      | $15.99 | #7D8079 | POL-RPL-001 | 1.24    | 205    | 60  |

    Given it is 14:00 on day 2
    When these rolls are bought:
      | buyer | filament           | grams | price  | location      | lot      | comment                       | paid by                    | bought at                                    |
      | Admin | Snow White PLA     | 1000  | $24.99 | Kobra X       | A2610-11 |                               | Admin $12.50, Alice $12.49 | https://shop.example/aurora-snow-white       |
      | Alice | Matte Pink PLA     | 260   | $27.99 | Kobra X       | A2609-32 | **Almost empty:** buy another one | Alice $7.28                | Filament Corner, 12 Mill Street              |
      | Ben   | Graphite Gray PLA+ | 1000  | $25.99 | Kobra X       | P7781    |                               | Ben $13.00, Admin $12.99   | https://shop.example/polyprint-graphite-gray |
      | Admin | Sunset Orange PLA  | 1000  | $21.99 | Adventurer 5M | P7802    |                               | Admin $21.99               |                                              |
    And Alice loads "Snow White PLA" into slot 1 of the Kobra X
    And Alice loads "Matte Pink PLA" into slot 2 of the Kobra X
    And Ben loads "Graphite Gray PLA+" into slot 4 of the Kobra X
    And Admin loads "Sunset Orange PLA" into the Adventurer 5M

    Given it is 13:00 on day 3
    When these models are uploaded:
      | owner | file                     | project               | tags         | looks like |
      | Alice | Spiral vase.stl          | Decor/Spiral vase     | decor, vase  | vase       |
      | Alice | Star lamp.stl            | Decor/Lamps/Star lamp | decor, light | star       |
      | Ben   | 12-tooth gear.stl        | Parts/12-tooth gear   | mechanical   | gear       |
      | Admin | Hexagonal pen holder.stl | Office/Pen holder     | organizer    | hex        |
      | Admin | Storage box.stl          | Office/Storage box    | organizer    | box        |
    And these print files are uploaded:
      | owner | file                                | project                | tags             | test | looks like | grams      | time       | printer       | filament                        |
      | Alice | Spiral vase_AD5M_PLA.gcode          | Decor/Spiral vase      | vase, pla        |      | vase       | 62.4       | 3 h 35 min | Adventurer 5M | Sunset Orange PLA               |
      | Admin | Hexagonal pen holder_AD5M_PLA.gcode | Office/Pen holder      | organizer        |      | hex        | 48.1       | 2 h 40 min | Adventurer 5M | Sunset Orange PLA               |
      | Ben   | 12-tooth gear_AD5M_PETG.gcode       | Parts/12-tooth gear    | mechanical, petg |      | gear       | 21.7       | 1 h 15 min | Adventurer 5M | Black PETG                      |
      | Admin | benchy_two_colors_KobraX.gcode      | Calibration/Two colors | test, multicolor | yes  | cone       | 12.4 + 6.2 | 1 h 10 min | Kobra X       | Matte Pink PLA + Snow White PLA |
      | Admin | Storage box_KobraX_PLA.gcode        | Office/Storage box     | organizer        |      | box        | 73.5       | 4 h 5 min  | Kobra X       | Graphite Gray PLA+              |
    And these models are uploaded:
      | owner | file          | project   | tags | looks like |
      | Frank | Wall hook.stl | Wall hook | home | cone       |
    And Alice shares the folder "Decor" with everyone
    And Ben lets Alice collaborate on the project "Parts/12-tooth gear" and lets Admin use it

    Given it is 12:00 on day 4
    When this maintenance is planned:
      | by    | task                       | printer       | repeats                           | first on day | notes                                               |
      | Admin | Lubricate the linear rails | Adventurer 5M | every 30 days                     | 10           | 1. Clean with **isopropyl alcohol**\n2. Apply *light* oil |
      | Admin | Replace the 0.4 mm nozzle  | Adventurer 5M | every 40 printing hours           |              | Check for wear after PETG.                          |
      | Ben   | Check the belt tension     | Kobra X       | every 2 weeks                     | 14           |                                                     |
      | Ben   | Clean the filament path    | Kobra X       | every 60 days                     | 62           | Blow out the 4-color hub.                           |
      | Admin | Replace the PTFE tube      | Kobra X       | every 60 printing hours           |              |                                                     |
      | Alice | Level the bed              | Adventurer 5M | 10 days after each time it’s done | 12           |                                                     |
      | Alice | Dust the camera lens       | Kobra X       | once                              | 20           |                                                     |

  Scenario: The first prints
    Given it is 12:00 on day 5
    When Admin starts printing "benchy_two_colors_KobraX.gcode"
    And the print finishes and Admin clears the plate
    And Admin notes it was printed for Admin: "Calibration of the two colors"
    And Admin closes its cost

    Given it is 10:00 on day 6
    When Chloe requests "Headphone stand", noting "Any color that is loaded is fine.":
      | file                  | looks like | grams | time      | printer       | filament          |
      | headphone_stand.gcode | cone       | 54.2  | 3 h 5 min | Adventurer 5M | Sunset Orange PLA |
    Given it is 11:00 on day 6
    When Ben approves "Headphone stand" at 0.31 kWh and puts it in the queue
    And Ben starts printing "Headphone stand"
    And the print finishes and Ben clears the plate
    And 20 minutes go by
    And Admin closes its cost

    Given it is 18:00 on day 6
    When Chloe comments on the print of "Headphone stand" with a photo: "Sturdy, and the orange looks great on my desk."

    Given it is 13:00 on day 8
    When Alice starts printing "Spiral vase_AD5M_PLA.gcode"
    And the print finishes and Alice clears the plate
    And Alice notes it was printed for Alice: "A vase for the living room"
    And Admin closes its cost
    And Alice comments on the file "Spiral vase_AD5M_PLA.gcode" with a photo: "Printed in **vase mode**. Holds water after a coat of *clear varnish*."
    And Alice lets everyone who can open "Spiral vase_AD5M_PLA.gcode" comment on it
    Given it is 19:00 on day 8
    When Emma comments on the file "Spiral vase_AD5M_PLA.gcode": "Lovely! Would it fit a bigger bouquet?"

    Given it is 14:00 on day 9
    When Admin records $43.80 paid by Admin for "Workshop electricity, first bill" under "Electricity", shared by all partners

    Given it is 17:00 on day 10
    When Alice does "Lubricate the linear rails": "Cleaned and oiled:\n\n- the X rails\n- the Y rails", with these costs under "Preventive maintenance", shared by the printer’s owners:
      | part                      | quantity | each  |
      | Light machine oil, 100 ml | 1        | $8.90 |

    Given it is 09:00 on day 11
    When Daniel requests "Event keychains (x6)", noting "Six of them, for Friday.":
      | file               | looks like | grams | time       | printer | filament       |
      | keychains_x6.gcode | star       | 27.8  | 1 h 35 min | Kobra X | Snow White PLA |
    Given it is 10:00 on day 11
    When Alice approves "Event keychains (x6)" at 0.16 kWh and puts it in the queue
    And Alice starts printing "Event keychains (x6)"
    And the print finishes and Alice clears the plate
    And 20 minutes go by
    And Admin closes its cost, charging nobody: "The workshop’s treat for the event"
    And Admin notes 6 pieces on its plate: "Handed to Daniel"
    Given it is 18:00 on day 11
    When Daniel comments on the filament "Snow White PLA" with a photo of it: "The keychains came out very clean. Does it yellow in the sun?"
    And Alice comments on the filament "Snow White PLA": "Mine has been by the window for a year and is still white."
    And Admin comments on the filament "Snow White PLA": "**210 °C** is enough. Hotter than that and it gets shiny."

    Given it is 16:00 on day 12
    When Alice does "Level the bed": "Front left corner was 0.1 mm low."

  Scenario: PETG week
    Given it is 09:00 on day 13
    When these rolls are bought:
      | buyer | filament   | grams | price  | location  | lot   | comment | paid by                 | bought at                       |
      | Ben   | Black PETG | 1000  | $23.99 | Dry box 1 | V0091 |         | Ben $14.39, Alice $9.60 | Filament Corner, 12 Mill Street |
    And Ben loads "Black PETG" into the Adventurer 5M
    And Ben preheats the Adventurer 5M to 240 °C and the bed to 75 °C
    And Ben homes the Adventurer 5M
    And Ben starts printing "12-tooth gear_AD5M_PETG.gcode"
    And the print finishes and Ben clears the plate
    And Ben turns off the heaters of the Adventurer 5M
    And Ben notes it was printed for Ben: "Spare gear for the drill press"
    And Admin closes its cost
    And Ben comments on the filament "Black PETG" with a photo of it: "~~240 °C~~ strings. These work better:\n\n- **235 °C**\n- less fan"
    And Ben comments on the "Black PETG" roll: "Opened today. Keep it in the dry box."
    And 30 minutes go by
    And Ben changes that comment to "Opened today. Keep it in the **dry box**, with the silica gel bag."

    Given it is 09:00 on day 14
    When Ben does "Check the belt tension": "The Y belt was slightly loose. Tightened it."
    And Ben requests "Stepper motor mount":
      | file               | looks like | grams | time       | printer       | filament   |
      | nema17_mount.gcode | box        | 66.9  | 3 h 50 min | Adventurer 5M | Black PETG |
    Given it is 10:00 on day 14
    When Admin approves "Stepper motor mount" at 0.42 kWh and puts it in the queue
    And Admin starts printing "Stepper motor mount", which gets to 58%
    And Admin stops it because "it came loose from the bed"
    And Admin marks it as failed: "Came loose from the bed halfway through"
    And Admin takes what it used off the roll
    And Admin closes its cost, charging nobody: "The bed was dirty, so nobody pays for this one"
    Given it is 09:00 on day 15
    When Ben puts "Stepper motor mount" in the queue
    And Admin starts printing "Stepper motor mount"
    And the print finishes and Admin clears the plate
    And 20 minutes go by
    And Admin closes its cost
    And Ben comments on the print of "Stepper motor mount": "This one held. Washing the plate with soap first made the difference."
    Given it is 17:00 on day 15
    When Admin comments on the filament "Black PETG": "> 235 °C\n\nAgreed. The bed needs all of its **75 °C**, or corners lift."
    And Alice comments on the filament "Black PETG": "Use the textured plate. It sticks too well to the smooth one."
    And Alice comments on the "Black PETG" roll: "Half of what I paid for is for the garden clips, so please leave me 300 g."
    And Ben comments on the "Black PETG" roll: "Sure. My next parts are small."

    Given it is 10:00 on day 16
    When Frank leaves the workshop, and Admin deletes the account and moves its files to Alice

  Scenario: More people, more rolls
    Given it is 09:00 on day 17
    When these rolls are bought:
      | buyer | filament       | grams | price  | location | lot      | comment | paid by      |
      | Chloe | Ocean Blue PLA | 1000  | $24.99 | Shelf A  | A2611-02 |         | Chloe $24.99 |
      | Alice | Leaf Green PLA | 640   | $19.99 | Shelf A  | V0107    |         | Alice $12.79 |
    And Chloe requests "Drawer organizer":
      | file                   | looks like | grams | time       | printer | filament           |
      | drawer_organizer.gcode | box        | 88.3  | 4 h 50 min | Kobra X | Graphite Gray PLA+ |
    Given it is 11:00 on day 17
    When Alice approves "Drawer organizer" at 0.48 kWh and puts it in the queue
    And Alice starts printing "Drawer organizer", which gets to 45%
    And Alice pauses it to remove a loose strand
    And 12 minutes go by
    And Alice resumes it
    And the print finishes and Alice clears the plate
    And Admin closes its cost, with the energy owed to Alice

    Given it is 13:00 on day 18
    When Alice records $39.00 paid by Alice for "Extra textured PEI plate" under "Upgrades", shared by the owners of the Kobra X
    Given it is 14:00 on day 19
    When Admin sells a quarter of Admin’s share of the Kobra X to Chloe for $90.00, in 4 monthly installments, the first due on day 20
    Given it is 16:00 on day 20
    When Chloe pays Admin the first installment of the Kobra X
    And Alice cancels the plan "Dust the camera lens" because "it’s part of cleaning the filament path now"

    Given it is 12:00 on day 21
    When Admin loads "Sunset Orange PLA" into the Adventurer 5M
    And Admin starts printing "Hexagonal pen holder_AD5M_PLA.gcode"
    And the print finishes and Admin clears the plate
    And Admin notes it was printed for Admin: "For the front desk"
    And Admin closes its cost
    Given it is 09:00 on day 22
    When Ben pays Admin $10.95: "Share of the first electricity bill"
    And Alice does "Level the bed": "Still level. Nothing to adjust."

    Given it is 09:00 on day 23
    When Alice requests "Cake topper", noting "Pink, please!":
      | file              | looks like | grams | time       | printer | filament       |
      | cake_topper.gcode | star       | 31.5  | 1 h 50 min | Kobra X | Matte Pink PLA |
    Given it is 10:00 on day 23
    When Admin approves "Cake topper" at 0.18 kWh and puts it in the queue
    And Admin starts printing "Cake topper"
    And the print finishes and Admin clears the plate
    And 20 minutes go by
    And Admin closes its cost
    And Alice comments on the filament "Matte Pink PLA" with a photo of it: "The matte finish hides the layer lines. Great for cake toppers."
    And Alice comments on the "Matte Pink PLA" roll with a photo of it: "Only about **215 g** left. Weigh it before a long print."
    Given it is 09:00 on day 24
    When Chloe comments on the filament "Matte Pink PLA": "Love this color! Is it strong enough for a phone stand?"
    And Ben comments on the filament "Matte Pink PLA": "Not really, matte PLA is brittle. Use Graphite Gray PLA+ for that."
    And Ben comments on the "Matte Pink PLA" roll: "It snapped once in the tube. Cut the first 20 cm before loading it."
    And Admin comments on the "Matte Pink PLA" roll: "I weighed it: the hub is right to within 3 g."
    And Alice comments on the "Matte Pink PLA" roll: "Thanks! I’ll buy another one next month."

  Scenario: Requests that took more than one try
    Given it is 12:00 on day 25
    When Daniel requests "Trophy replica":
      | file            | looks like | grams | time | printer | filament           |
      | trophy_v1.gcode | vase       | 240.5 | 13 h | Kobra X | Graphite Gray PLA+ |
    Given it is 15:00 on day 25
    When Alice rejects "Trophy replica" with a photo: "It uses **too much filament**. Could you:\n\n1. scale it down to *50%*\n2. send the new file here"
    Given it is 12:00 on day 26
    When Daniel sends a new file for "Trophy replica" with a photo, saying "Scaled down to **50%**":
      | file            | looks like | grams | time       | printer | filament           |
      | trophy_v2.gcode | vase       | 58.7  | 3 h 20 min | Kobra X | Graphite Gray PLA+ |
    Given it is 14:00 on day 26
    When Alice approves "Trophy replica" at 0.33 kWh and puts it in the queue, with a photo: "**Much better!**"
    And Alice starts printing "Trophy replica"
    And the print finishes and Alice clears the plate
    And 20 minutes go by
    And Admin closes its cost, charging nobody: "A gift from the group"
    And Daniel comments on the print of "Trophy replica" with a photo: "Everyone at the party asked where I bought it."
    Given it is 20:00 on day 26
    When Daniel comments on the filament "Graphite Gray PLA+": "Looks like real metal from a distance."
    And Alice comments on the filament "Graphite Gray PLA+" with a photo of it: "A 0.2 mm layer hides the lines best in this color."
    And Ben comments on the "Graphite Gray PLA+" roll: "The end was tangled. I rewound it, so it runs freely now."
    And Admin comments on the "Graphite Gray PLA+" roll: "Good catch. That explains the noise on the Kobra X."

    Given it is 09:00 on day 28
    When Ben does "Check the belt tension": "No slack."
    Given it is 15:00 on day 28
    When Ben uploads version 2 of "12-tooth gear.stl", 5% larger: "Center hole widened for a 5 mm shaft"
    And Alice uploads version 3 of "12-tooth gear.stl", 20% larger: "Larger version for the drill press"
    And Ben goes back to version 2 of "12-tooth gear.stl"
    And Ben pins version 1 of "12-tooth gear.stl" so its file is kept

    Given it is 10:00 on day 29
    When Chloe requests "Door ornament":
      | file                | looks like | grams | time       | printer       | filament          |
      | door_ornament.gcode | star       | 40.2  | 2 h 20 min | Adventurer 5M | Sunset Orange PLA |
    Given it is 14:00 on day 29
    When Chloe cancels "Door ornament" before anyone reviews it

  Scenario: Keeping the printers healthy
    Given it is 09:00 on day 30
    When Ben does "Replace the 0.4 mm nozzle": "1. Fitted a new brass nozzle\n2. Calibrated the *Z offset*", with these costs under "Spare parts", shared by the printer’s owners:
      | part                 | quantity | each  |
      | Brass nozzle, 0.4 mm | 2        | $4.50 |
      | Other costs          |          | $3.00 |

    Given it is 12:00 on day 31
    When Alice records the repair "Unclog the extruder" on the Kobra X: "Leftover matte PLA in the hotend. A cold pull cleared it."
    And Admin records the repair "Replace the part cooling fan" on the Adventurer 5M: "The old fan was noisy.", with these parts:
      | part           | quantity | each   |
      | 5015 fan, 24 V | 1        | $11.50 |
    And Admin attaches a photo of the fan to that repair
    And Admin records that repair again by mistake
    And Admin undoes the second record of that repair because "it had been saved twice"
    And Admin corrects the price of the fan from $11.50 to $12.50
    And Admin adds 2.5 hours to the meter of the Kobra X for prints made from its own screen

    Given it is 12:00 on day 32
    When Admin creates the expense category "Workshop supplies"
    And Ben records $18.40 paid by Ben for "Flush cutters and a spatula" under "Tools", shared by all partners
    And Admin records $12.60 paid by Chloe for "Isopropyl alcohol and wipes" under "Workshop supplies", shared by all partners
    Given it is 16:00 on day 33
    When Alice does "Level the bed": "Leveled again after the nozzle change."

  Scenario: Flexible parts and shared costs
    Given it is 09:00 on day 34
    When these rolls are bought:
      | buyer | filament           | grams | price  | location  | lot   | comment                         | paid by      | bought at                             |
      | Admin | Signal Red TPU 95A | 730   | $34.99 | Dry box 1 | P5520 | **Dry for 6 h** at 50 °C before use | Admin $25.54 | https://flexparts.example/tpu-95a-red |
    And Admin loads "Signal Red TPU 95A" into the Adventurer 5M
    And Chloe requests "Soft phone case", noting "Flexible, please.":
      | file                 | looks like | grams | time       | printer       | filament           |
      | phone_case_tpu.gcode | box        | 33.4  | 2 h 55 min | Adventurer 5M | Signal Red TPU 95A |
    Given it is 10:00 on day 34
    When Admin approves "Soft phone case" at 0.27 kWh and puts it in the queue
    And Admin starts printing "Soft phone case"
    And the print finishes and Admin clears the plate
    And 20 minutes go by
    And Admin closes its cost
    And Admin comments on the filament "Signal Red TPU 95A" with a photo of it: "### How to print it\n\n- slowly, at **30 mm/s**\n- *never* through the 4-color hub\n\nMore in [the maker’s guide](https://flexparts.example/tpu-95a-guide)."
    And Admin comments on the "Signal Red TPU 95A" roll with a photo of it: "Dried for 6 h before this case. No bubbles."
    And Admin loads "Sunset Orange PLA" into the Adventurer 5M
    Given it is 18:00 on day 34
    When Chloe comments on the filament "Signal Red TPU 95A": "The case fits perfectly and survived its first fall."
    And Ben comments on the filament "Signal Red TPU 95A": "Turn retraction almost off, or it jams."
    And Chloe comments on the "Signal Red TPU 95A" roll: "Is there enough left for a second case?"
    And Admin comments on the "Signal Red TPU 95A" roll: "Plenty, almost 700 g. Dry it again first."

    Given it is 12:00 on day 35
    When Admin records $99.00 paid by Admin for "Filament shipping (wrong amount)" under "Shipping", shared by all partners
    Given it is 13:00 on day 35
    When Admin reverses that expense because "the amount was typed wrong"
    And Admin records $9.90 paid by Admin for "Filament shipping" under "Shipping", shared by all partners
    Given it is 12:00 on day 36
    When Admin records $51.20 paid by Admin for "Workshop electricity, second bill" under "Electricity", shared by all partners
    And Chloe chips in $6.00 for a share of the "Snow White PLA" roll
    And Chloe gives Alice 250 g of the "Ocean Blue PLA" roll
    And Alice sells Ben 200 g of the "Leaf Green PLA" roll for $4.00, paid on the spot
    And Chloe comments on the "Snow White PLA" roll: "I paid for a share of this one, for the window decorations."
    Given it is 18:00 on day 36
    When Alice comments on the "Snow White PLA" roll: "Welcome aboard! It’s in slot 1 of the Kobra X."
    And Admin comments on the "Snow White PLA" roll: "When it gets below 200 g, tell me and I’ll order the next one."

    Given it is 09:00 on day 37
    When Chloe requests "Succulent pot":
      | file                | looks like | grams | time       | printer       | filament          |
      | succulent_pot.gcode | vase       | 45.6  | 2 h 30 min | Adventurer 5M | Sunset Orange PLA |
    Given it is 10:00 on day 37
    When Ben approves "Succulent pot" at 0.25 kWh and puts it in the queue
    And Ben starts printing "Succulent pot"
    And the print finishes and Ben clears the plate
    And 20 minutes go by
    And Admin closes its cost

    Given it is 09:00 on day 39
    When Ben requests "Remote control cover":
      | file               | looks like | grams | time       | printer | filament       |
      | remote_cover.gcode | hex        | 37.2  | 2 h 10 min | Kobra X | Snow White PLA |
    Given it is 10:00 on day 39
    When Alice approves "Remote control cover" at 0.21 kWh and puts it in the queue
    And Alice starts printing "Remote control cover", which gets to 34%
    And Alice stops it because "Ben spotted the wrong button layout"
    And Alice takes what it used off the roll
    And Admin closes its cost: "Ben pays for the filament used so far"
    Given it is 09:00 on day 40
    When Alice pays Admin $20.00: "Partial settlement"

  Scenario: Automations and everyday use
    Given it is 10:00 on day 41
    When Admin connects the Adventurer 5M’s smart plug and the buttons "Workshop lights" and "Desk" to Home Assistant
    And Home Assistant reports that the Adventurer 5M’s plug is on
    And Ben switches off the light of the Kobra X

    Given it is 09:00 on day 42
    When Ben does "Check the belt tension": "Both belts are fine."
    And Admin starts printing "Storage box_KobraX_PLA.gcode", which gets to 20%
    And Admin switches it to Sport speed
    And the print finishes and Admin clears the plate
    And Ben notes it was printed for Alice: "Alice asked for it in the group chat"
    And Admin closes its cost
    And Admin lets Alice use the project "Office/Storage box"
    And Alice comments on the file "Storage box_KobraX_PLA.gcode", only for its owner: "The lid is a bit tight. Could the next version have 0.2 mm more room?"

    Given it is 11:00 on day 43
    When Admin logs 2 plates of wall hooks, 8 pieces each, printed before the hub was watching
    And Alice renames the folder "Decor/Lamps" to "Decor/Lighting"
    And Alice renames "Wall hook.stl" to "Sturdy wall hook.stl" and moves it to the new project "Home/Wall hook"

    Given it is 09:00 on day 44
    When Alice requests "Vase for the lobby" with the file "Spiral vase_AD5M_PLA.gcode" from the library
    Given it is 10:00 on day 44
    When Admin approves "Vase for the lobby" at 0.36 kWh and puts it in the queue
    And Alice takes "Vase for the lobby" out of the queue because "the lobby is being painted"
    And Ben comments on the file "Spiral vase_AD5M_PLA.gcode": "Who took the last coffee?"
    And Admin deletes that comment because "it isn’t about the file"

    Given it is 10:00 on day 45
    When these rolls are bought:
      | buyer | filament          | grams | price  | location | lot      | comment            | paid by      |
      | Alice | Matte Pink PLA    | 1000  | $27.99 | Shelf A  | A2612-05 |                    | Alice $27.99 |
      | Ben   | Natural ABS       | 415   | $22.99 | Shelf B  | V0066    |                    | Ben $9.54    |
      | Admin | Sunset Orange PLA | 0     | $21.99 | Shelf B  | P7410    | Kept for the label |              |
    And Admin archives the empty "Sunset Orange PLA" roll
    And Alice signs in from a phone

  Scenario: Rolls for four, and one for everyone
    # Four shares of 250 g, and Chloe alone prints 700 g: all of hers and 150 g of each
    # of the others, who keep 100 g. She owes $3.00 to each of them.
    Given it is 11:00 on day 45
    When these rolls are bought:
      | buyer | filament         | grams | price  | location | lot      | comment | paid by                                          |
      | Admin | Copper Brown PLA | 1000  | $20.00 | Kobra X  | A2612-19 |         | Admin $5.00, Alice $5.00, Ben $5.00, Chloe $5.00 |
    And Admin loads "Copper Brown PLA" into slot 1 of the Kobra X
    And Chloe requests "Balcony planters (x4)", noting "I’ll pay for what goes over my share.":
      | file                   | looks like | grams | time | printer | filament         |
      | balcony_planters.gcode | vase       | 700   | 20 h | Kobra X | Copper Brown PLA |
    And Admin approves "Balcony planters (x4)" at 2.00 kWh and puts it in the queue
    And Admin starts printing "Balcony planters (x4)"
    And the print finishes and Admin clears the plate
    And Admin closes its cost

    # Four equal shares. Nobody is charged for these prints, so each one comes out of
    # every share: all keep 105.7 g, used by others, by the owner or by both.
    Given it is 08:00 on day 46
    When these rolls are bought:
      | buyer | filament          | grams | price  | location      | lot      | comment                        | paid by                                          |
      | Admin | Slate Violet PLA  | 1000  | $20.00 | Kobra X       | V0112    |                                | Admin $5.00, Alice $5.00, Ben $5.00, Chloe $5.00 |
      | Alice | Recycled Gray PLA | 1000  | $0.00  | Adventurer 5M | P7455    | A sample from the shop.        |                                                  |
    And Admin loads "Slate Violet PLA" into slot 1 of the Kobra X
    And Alice loads "Recycled Gray PLA" into the Adventurer 5M
    And Ben requests "Cable clips for the workshop":
      | file              | looks like | grams | time   | printer | filament         |
      | cable_clips.gcode | box        | 12    | 40 min | Kobra X | Slate Violet PLA |
    And Chloe requests "Stage lantern", noting "For the open day.":
      | file                | looks like | grams | time | printer | filament         |
      | stage_lantern.gcode | vase       | 565.2 | 19 h | Kobra X | Slate Violet PLA |
    Given it is 09:00 on day 46
    When Admin approves "Cable clips for the workshop" at 0.07 kWh and puts it in the queue
    And Admin approves "Stage lantern" at 1.90 kWh and puts it in the queue
    And Admin starts printing "Cable clips for the workshop"
    And the print finishes and Admin clears the plate
    And Admin closes its cost, charging nobody: "The whole workshop uses them"
    And Admin starts printing "Stage lantern"
    And the print finishes and Admin clears the plate
    And Admin closes its cost, charging nobody: "Made for the open day"
    And Admin loads "Snow White PLA" into slot 1 of the Kobra X

    # A free roll has no shares: 500 g went to one person, 50 g to another.
    Given it is 08:00 on day 47
    When Alice requests "Garden planter":
      | file                 | looks like | grams | time | printer       | filament          |
      | garden_planter.gcode | vase       | 500   | 16 h | Adventurer 5M | Recycled Gray PLA |
    And Ben requests "Spool holder":
      | file               | looks like | grams | time | printer       | filament          |
      | spool_holder.gcode | hex        | 50    | 2 h  | Adventurer 5M | Recycled Gray PLA |
    And Admin approves "Garden planter" at 1.60 kWh and puts it in the queue
    And Admin approves "Spool holder" at 0.22 kWh and puts it in the queue
    And Admin starts printing "Spool holder"
    And the print finishes and Admin clears the plate
    And Admin closes its cost
    And Admin starts printing "Garden planter"
    And the print finishes and Admin clears the plate
    And Admin closes its cost
    And Admin loads "Sunset Orange PLA" into the Adventurer 5M

  Scenario: A busy last week
    Given it is 09:00 on day 48
    When Alice requests "Party favors (x4)":
      | file                  | looks like | grams | time | printer       | filament          |
      | party_favors_x4.gcode | star       | 52.4  | 3 h  | Adventurer 5M | Sunset Orange PLA |
    Given it is 10:00 on day 48
    When Ben approves "Party favors (x4)" at 0.30 kWh and puts it in the queue
    And Ben starts printing "Party favors (x4)"
    And the print finishes and Ben clears the plate
    And 20 minutes go by
    And Admin closes its cost
    Given it is 09:00 on day 49
    When Admin asks Chloe for the second installment, and the payment is recorded

    # Two people ask for the same file. It's printed once on day 52, without saying for whom.
    Given it is 12:00 on day 50
    When Chloe requests "Coaster for the living room":
      | file          | looks like | grams | time       | printer       | filament          |
      | coaster.gcode | hex        | 26.4  | 1 h 30 min | Adventurer 5M | Sunset Orange PLA |
    And Ben requests "Workshop coaster":
      | file          | looks like | grams | time       | printer       | filament          |
      | coaster.gcode | hex        | 26.4  | 1 h 30 min | Adventurer 5M | Sunset Orange PLA |
    And Admin approves "Coaster for the living room" at 0.15 kWh, without queueing it
    And Admin approves "Workshop coaster" at 0.15 kWh, without queueing it

    # Nobody closes the cost of this one.
    Given it is 09:00 on day 51
    When Chloe requests "Star for the window":
      | file              | looks like | grams | time | printer | filament       |
      | window_star.gcode | star       | 34.9  | 2 h  | Kobra X | Snow White PLA |
    Given it is 10:00 on day 51
    When Admin approves "Star for the window" at 0.20 kWh and puts it in the queue
    And Admin starts printing "Star for the window"
    And the print finishes and Admin clears the plate

    Given it is 09:00 on day 52
    When Emma signs in after a month away and looks at the printers
    # Nobody says who these two prints were for.
    Given it is 12:00 on day 52
    When Alice starts printing "Spiral vase_AD5M_PLA.gcode"
    And the print finishes and Alice clears the plate
    Given it is 17:00 on day 52
    When these print files are uploaded:
      | owner | file          | project       | tags | looks like | grams | time       | printer       | filament          |
      | Alice | coaster.gcode | Decor/Coaster | pla  | hex        | 26.4  | 1 h 30 min | Adventurer 5M | Sunset Orange PLA |
    And Alice starts printing "coaster.gcode"
    And the print finishes and Alice clears the plate

    # Still waiting for a new version.
    Given it is 09:00 on day 53
    When Daniel requests "Bike light bracket", noting "For a 32 mm handlebar.":
      | file               | looks like | grams | time       | printer | filament           |
      | bike_bracket.gcode | hex        | 24.6  | 1 h 20 min | Kobra X | Graphite Gray PLA+ |
    Given it is 11:00 on day 53
    When Ben rejects "Bike light bracket" with a photo: "The clamp would **snap along the layers**. Please:\n\n- turn it on its side\n- use *4 walls*"

    Given it is 10:00 on day 54
    When Chloe requests "Phone stand":
      | file                 | looks like | grams | time       | printer       | filament          |
      | phone_stand_v2.gcode | cone       | 29.4  | 1 h 40 min | Adventurer 5M | Sunset Orange PLA |
    And Daniel requests "Board game pieces", noting "Gray is fine.":
      | file                    | looks like | grams | time       | printer | filament           |
      | board_game_pieces.gcode | hex        | 41.8  | 2 h 25 min | Kobra X | Graphite Gray PLA+ |
    And Alice requests "Candle holder", noting "I need it by the weekend.":
      | file                | looks like | grams | time      | printer | filament       |
      | candle_holder.gcode | vase       | 38.3  | 2 h 5 min | Kobra X | Snow White PLA |
    Given it is 14:00 on day 54
    When Admin approves "Phone stand" at 0.17 kWh and puts it in the queue
    And Admin approves "Board game pieces" at 0.24 kWh and puts it in the queue
    And Ben approves "Candle holder" at 0.21 kWh and puts it in the queue
    And Admin moves "Candle holder" to the front of the queue because "it’s needed by the weekend"

    Given it is 09:00 on day 55
    When Ben requests "Electrical box lid":
      | file          | looks like | grams | time       | printer       | filament          |
      | box_lid.gcode | box        | 35.1  | 1 h 55 min | Adventurer 5M | Sunset Orange PLA |
    And Alice approves "Electrical box lid" at 0.18 kWh, without queueing it: "Approved. Put it in the queue whenever you like."
    Given it is 14:00 on day 55
    When Ben skips this week’s "Check the belt tension": "The printer is busy, so this waits for the next date."
    Given it is 16:00 on day 55
    When Chloe requests "Dragon miniature", noting "With **tree supports**, if possible.":
      | file                   | looks like | grams | time       | printer | filament       |
      | dragon_miniature.gcode | cone       | 22.6  | 2 h 45 min | Kobra X | Matte Pink PLA |
    Given it is 17:00 on day 55
    When Daniel requests "Garden hose adapter":
      | file               | looks like | grams | time       | printer | filament       |
      | hose_adapter.gcode | gear       | 19.3  | 1 h 10 min | Kobra X | Snow White PLA |
    Given it is 19:00 on day 55
    When Ben reads every notification
    And Admin puts off reviewing "Dragon miniature" for two days

  Scenario: The demo is ready
    Then the story ended before today
    And Spoolman gets the dates of the story
    And all the data is in English, and its fingerprint and the written story are saved
    And everyone signs out
