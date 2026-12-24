/* Field Tools \u2014 SLI schedule export (window.FTSli), used by sli_export.html (Office version only).

   Turns a project's schedule items (lib/schedules.js, read from the plan PDF) into Excel files for the QT workbook's
   SLI importer: one workbook per discipline (Lighting, Signal, ITS). Every workbook has the same layout on every
   project and follows the SLI Standard Schedule (v4.1):

     \u2022 one tab per standard schedule, with the standard sheet name, title (row 5) and header rows (6-8, merged cells
       included), data under them. Column A is the row index, or the plan sheet where the standard has a SHEET column.
       Numbers are split like the standard: sheet # in column B, item # in column C ("0301" -> 03 | 01, "03a" -> 03 | a);
       stations as label | station ("LE" | 101+20.00). Every tab is there even when the project has none of it.
     \u2022 to the right of the standard columns, after one empty column, a FIELD TOOLS block (FT NUMBER, FT STATION - OFFSET,
       FT OCR CHECK, ...) that the importer macro reads by name; plan columns the standard has no place for go in
       FT OTHER PLAN COLUMNS.
     \u2022 a QUANTITIES tab: one line per item and pay component (3" conduit, #8 conductor, NO. 5 pull box, ...) with the
       quantity worked out (count x length for conduit runs), its unit and the bid item number when known;
     \u2022 an INFO tab: format tag, project, discipline, export date.

   Existing items (EX. column / green rows) get a row but no quantities, like the importer's green-font rule.
   Non-ASCII is written as \\uXXXX on purpose. */
(function (root) {
  'use strict';
  const FORMAT = 'FT-SLI 2';
  const DISCIPLINES = ['Lighting', 'Signal', 'ITS'];
  // SLI Standard Schedule v4.1: sheet name, header rows (from row 6), last column, header cells [row, col (0 = A), text],
  // merged ranges and column widths. Generated from the standard workbook; don't edit by hand.
  const TPL = [{"name":"COND SCHED WORKSHEET","nh":3,"last":97,"cells":[[5,1,"CONDUIT RUN SCHEDULE"],[6,1,"CON. RUN"],[6,3,"FROM"],[6,4,"TYPE"],[6,5,"TO"],[6,6,"TYPE"],[6,7,"LEN. LINFT"],[6,8,"DIR. DRILL"],[6,9,"DD LINFT"],[6,10,"NTV BACK FILL"],[6,11,"CONDUIT"],[6,27,"POWER"],[6,66,"FIBER"],[6,78,"CCTV"],[6,80,"FLIR"],[6,82,"RADAR DETECTOR SYSTEM"],[6,84,"HAR SYSTEM"],[6,86,"ETHERNET"],[6,88,"SIGNALS"],[6,96,"COMMENTS"],[7,11,"EX."],[7,12,"PLASTIC"],[7,20,"METAL"],[7,27,"CIRCUIT"],[7,31,"CU WIRE"],[7,32,"AL WIRE"],[7,33,"EX."],[7,34,"GROUND"],[7,50,"POWER"],[7,66,"EX."],[7,67,"SMFO"],[7,68,"MMFO"],[7,69,"BC"],[7,70,"12 FOC"],[7,71,"24 FOC"],[7,72,"36 FOC"],[7,73,"48 FOC"],[7,74,"60 FOC"],[7,75,"72 FOC"],[7,76,"96 FOC"],[7,77,"144 FOC"],[7,78,"EX."],[7,79,"ETHERNET"],[7,80,"EX."],[7,81,"COMP. CABLE"],[7,82,"EX."],[7,83,"ETHER. CABLE"],[7,84,"EX."],[7,85,"HAR CABLE**"],[7,86,"EX."],[7,87,"ETHERNET CABLE"],[7,88,"EX."],[7,89,"SIGNAL CABLE CONDUCTOR"],[7,92,"VIDEO DETECTION"],[7,94,"EVD"],[7,95,"LOOP"],[8,12,"1\""],[8,13,"1-1/4\""],[8,14,"1-1/2\""],[8,15,"2\""],[8,16,"2-1/2\""],[8,17,"3\""],[8,18,"4\""],[8,19,"MULTIDUCT"],[8,20,"1\""],[8,21,"1-1/4\""],[8,22,"1-1/2\""],[8,23,"2\""],[8,24,"2-1/2\""],[8,25,"3\""],[8,26,"4\""],[8,27,"SP #"],[8,28,"-"],[8,29,"CKT #"],[8,30,"VOLTAGE"],[8,34,"#10"],[8,35,"#8"],[8,36,"#6"],[8,37,"#4"],[8,38,"#3"],[8,39,"#2"],[8,40,"#1"],[8,41,"#1/0"],[8,42,"#2/0"],[8,43,"#3/0"],[8,44,"#4/0"],[8,45,"250"],[8,46,"300"],[8,47,"350"],[8,48,"400"],[8,49,"500"],[8,50,"#10"],[8,51,"#8"],[8,52,"#6"],[8,53,"#4"],[8,54,"#3"],[8,55,"#2"],[8,56,"#1"],[8,57,"#1/0"],[8,58,"#2/0"],[8,59,"#3/0"],[8,60,"#4/0"],[8,61,"250"],[8,62,"300"],[8,63,"350"],[8,64,"400"],[8,65,"500"],[8,89,"5 #14"],[8,90,"15 #14"],[8,91,"25 #14"],[8,92,"3 #14"],[8,93,"COAXIAL"],[8,94,"3 #20"],[8,95,"LEAD-IN"]],"merges":["AB6:BN6","AB7:AE7","AF7:AF8","AG7:AG8","AH7:AH8","AI7:AX7","AY7:BN7","B5:CS5","B6:C8","BO6:BZ6","BO7:BO8","BP7:BP8","BQ7:BQ8","BR7:BR8","BS7:BS8","BT7:BT8","BU7:BU8","BV7:BV8","BW7:BW8","BX7:BX8","BY7:BY8","BZ7:BZ8","CA6:CB6","CA7:CA8","CB7:CB8","CC6:CD6","CC7:CC8","CD7:CD8","CE6:CF6","CE7:CE8","CF7:CF8","CG6:CH6","CG7:CG8","CH7:CH8","CI6:CJ6","CI7:CI8","CJ7:CJ8","CK6:CR6","CK7:CK8","CL7:CN7","CO7:CP7","CS6:CS8","D6:D8","E6:E8","F6:F8","G6:G8","H6:H8","I6:I8","J6:J8","K6:K8","L6:AA6","L7:L8","M7:T7","U7:AA7"],"w":[25.6,4.3,13.0,28.6,31.3,28.6,31.3,7.1,13.0,13.0,13.0,4.3,9.1,13.0,13.0,9.1,9.1,9.1,13.0,16.0,9.1,13.0,13.0,13.0,13.0,13.0,13.0,7.1,4.3,7.1,13.0,6.6,13.0,4.3,6.6,13.0,13.0,13.0,13.0,13.0,13.0,6.6,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,6.6,13.0,13.0,13.0,13.0,13.0,13.0,6.6,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,4.3,7.6,13.0,7.1,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,4.3,11.4,4.3,10.6,4.3,20.0,4.3,20.0,4.3,12.3,4.3,10.3,13.0,13.0,13.0,13.0,13.0,13.0,56.6]},{"name":"PULL BOX SCHEDULE","nh":2,"last":17,"cells":[[5,1,"PULL BOX SCHEDULE"],[6,1,"NO."],[6,3,"STATION"],[6,5,"OFFSET"],[6,6,"LT/RT"],[6,7,"EX."],[6,8,"REMOVE EXISTING"],[6,9,"PULL BOX TYPE"],[6,10,"LOCKING LID"],[6,11,"BURIED"],[6,12,"CONCRETE COLLAR"],[6,13,"HEAVY LID"],[6,14,"SIGN ISLAND REQ'D"],[6,15,"LOCK"],[6,16,"COMMENTS"]],"merges":["B5:Q5","B6:C7","D6:E7","F6:F7","G6:G7","H6:H7","I6:I7","J6:J7","K6:K7","L6:L7","M6:M7","N6:N7","O6:O7","P6:P7","Q6:Q7"],"w":[9.1,4.3,13.0,8.0,15.7,9.4,7.6,4.3,10.7,32.9,12.9,13.0,13.0,13.0,15.7,10.7,57.1]},{"name":"STREET LUMINAIRE SCHEDULE","nh":3,"last":27,"cells":[[5,1,"STREET LIGHTING LUMINAIRE SCHEDULE"],[6,1,"POLE"],[6,11,"LUMINAIRE"],[6,21,"IN-POLE QUANTITIES"],[6,26,"COMMENTS"],[7,1,"NO."],[7,3,"STATION"],[7,5,"OFFSET"],[7,6,"LT/RT"],[7,7,"TYPE"],[7,8,"SAFETY BASE"],[7,9,"SIGN ISLAND REQ'D"],[7,10,"EX."],[7,11,"EX."],[7,12,"REMOVE EXISTING LUM'R"],[7,13,"REMOVE & REPLACE LUM'R"],[7,14,"SERV. PED"],[7,15,"CKT"],[7,16,"# OF LUM'R"],[7,17,"QUAD"],[7,18,"ARM LENGTH"],[7,19,"PHOTOCELL"],[7,20,"TYPE"],[7,21,"EX."],[7,22,"LUMINAIRE"],[7,25,"CCTV"],[8,22,"NO. 10"],[8,23,"NO. 8"],[8,24,"NO. 6"],[8,25,"COMP. CABLE"]],"merges":["AA6:AA8","B5:AA5","B6:K6","B7:C8","D7:E8","F7:F8","G7:G8","H7:H8","I7:I8","J7:J8","K7:K8","L6:U6","L7:L8","M7:M8","N7:N8","O7:O8","P7:P8","Q7:Q8","R7:R8","S7:S8","T7:T8","U7:U8","V6:Z6","V7:V8","W7:Y7"],"w":[9.1,4.3,13.0,8.0,15.7,9.4,7.6,21.3,10.7,13.0,4.3,13.0,12.7,13.0,9.4,13.0,13.0,13.0,13.0,13.0,35.7,4.3,9.4,13.0,13.0,13.0,57.1]},{"name":"POLE SCHEDULE","nh":3,"last":67,"cells":[[5,1,"POLE SCHEDULE"],[6,1,"POLE"],[6,11,"LUMINAIRE"],[6,21,"DEVICES"],[6,37,"RRFB"],[6,42,"IN-POLE QUANTITIES"],[6,66,"COMMENTS"],[7,1,"NO."],[7,3,"STATION"],[7,5,"OFFSET"],[7,6,"LT/RT"],[7,7,"TYPE"],[7,8,"SAFETY BASE"],[7,9,"SIGN ISLAND REQ'D"],[7,10,"EX."],[7,11,"EX."],[7,12,"REMOVE EXISTING LUM'R"],[7,13,"REMOVE & REPLACE LUM'R"],[7,14,"SERV. PED"],[7,15,"CKT"],[7,16,"# OF LUM'R"],[7,17,"QUAD"],[7,18,"ARM LENGTH"],[7,19,"PHOTOCELL"],[7,20,"TYPE"],[7,21,"EX."],[7,22,"CCTV (FIXED)"],[7,23,"CCTV (PTZ)"],[7,24,"CCTV LOWERING DEVICE"],[7,25,"ILLUMINATOR"],[7,26,"1W1C FLASHER (POST TOP)"],[7,27,"1W1C FLASHER (BRACKET)"],[7,28,"HAR"],[7,29,"SOLAR EQUIP."],[7,30,"M.WAVE RADIO"],[7,31,"RWIS"],[7,32,"CABINET (POLE MOUNTED)"],[7,33,"JUNCTION BOX (POLE MOUNTED)"],[7,34,"FLIR"],[7,35,"RDS"],[7,36,"RAMP METER"],[7,37,"EX."],[7,38,"QUAD"],[7,39,"ARM LENGTH"],[7,40,"DUAL MNT."],[7,41,"TYPE"],[7,42,"EX."],[7,43,"CONDUCTOR"],[7,59,"VIDEO CABLE"],[7,61,"CCTV"],[7,62,"FLIR"],[7,63,"RDS"],[7,64,"FIBER OPTIC"],[7,65,"ETHERNET"],[8,43,"NO. 10"],[8,44,"NO. 8"],[8,45,"NO. 6"],[8,46,"#4"],[8,47,"#3"],[8,48,"#2"],[8,49,"#1"],[8,50,"#1/0"],[8,51,"#2/0"],[8,52,"#3/0"],[8,53,"#4/0"],[8,54,"250"],[8,55,"300"],[8,56,"350"],[8,57,"400"],[8,58,"500"],[8,59,"3 COND. NO. 14"],[8,60,"COAX"],[8,61,"COMP. CABLE"],[8,62,"COMP. CABLE"],[8,63,"ETHERNET CABLE"],[8,64,"BRANCH CABLE"],[8,65,"ETHERNET CABLE"]],"merges":["AA7:AA8","AB7:AB8","AC7:AC8","AD7:AD8","AE7:AE8","AF7:AF8","AG7:AG8","AH7:AH8","AI7:AI8","AJ7:AJ8","AK7:AK8","AL6:AP6","AL7:AL8","AM7:AM8","AN7:AN8","AO7:AO8","AP7:AP8","AQ6:BN6","AQ7:AQ8","AR7:BG7","B5:BO5","B6:K6","B7:C8","BH7:BI7","BO6:BO8","D7:E8","F7:F8","G7:G8","H7:H8","I7:I8","J7:J8","K7:K8","L6:U6","L7:L8","M7:M8","N7:N8","O7:O8","P7:P8","Q7:Q8","R7:R8","S7:S8","T7:T8","U7:U8","V6:AK6","V7:V8","W7:W8","X7:X8","Y7:Y8","Z7:Z8"],"w":[9.1,4.3,13.0,8.0,15.7,9.4,7.6,21.3,10.7,13.0,4.3,13.0,12.7,13.0,9.4,13.0,13.0,13.0,13.0,13.0,35.7,4.3,9.4,13.0,12.7,15.7,13.0,13.0,9.4,13.0,13.0,13.0,12.7,13.0,13.0,9.4,13.0,4.3,9.4,13.0,13.0,35.7,4.3,9.4,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,12.7,13.0,13.0,13.0,13.0,57.1]},{"name":"SIGNAL POLE SCHED WORKSHEET","nh":3,"last":62,"cells":[[5,1,"SIGNAL POLE SCHEDULE"],[6,1,"POLE"],[6,15,"SIGNALS (VEHICLE)"],[6,19,"SIGNALS (PEDESTRIAN)"],[6,23,"PEDESTRIAN BUTTON"],[6,27,"LUMINAIRE"],[6,33,"DEVICES"],[6,48,"IN-POLE QUANTITIES"],[6,61,"COMMENTS"],[7,1,"NO."],[7,3,"STATION"],[7,5,"OFFSET"],[7,6,"LT/RT"],[7,7,"TYPE"],[7,8,"SAFETY BASE"],[7,9,"SIGN ISLAND REQ'D"],[7,10,"EX."],[7,11,"SIGNAL ARM"],[7,15,"EX."],[7,16,"QUAD"],[7,17,"MOUNT"],[7,18,"TYPE"],[7,19,"EX."],[7,20,"QUAD"],[7,21,"MOUNT"],[7,22,"TYPE"],[7,23,"EX."],[7,24,"NO."],[7,25,"QUAD"],[7,26,"ARROW (SIGN)"],[7,27,"EX."],[7,28,"REMOVE EXISTING LUM'R"],[7,29,"REMOVE & REPLACE LUM'R"],[7,30,"QUAD"],[7,31,"ARM LENGTH"],[7,32,"TYPE"],[7,33,"EX."],[7,34,"CCTV (FIXED)"],[7,35,"CCTV (PTZ)"],[7,36,"SOLAR PANELS"],[7,37,"MICROWAVE RADIO"],[7,38,"RWIS"],[7,39,"CABINET (POLE MOUNTED)"],[7,40,"RDS"],[7,41,"ISNS, SINGLE FACE 6'"],[7,42,"ISNS, DOUBLE FACE 6'"],[7,43,"ISNS, SINGLE FACE 8'"],[7,44,"ISNS, DOUBLE FACE 8'"],[7,45,"ISNS MOUNT TYPE"],[7,46,"EVD"],[7,47,"VIDEO DETECTION CAMERA"],[7,48,"EX."],[7,49,"LUMINAIRE"],[7,52,"VIDEO CABLE"],[7,54,"EVD"],[7,55,"SIGNAL CABLE"],[7,59,"ISNS"],[7,60,"CCTV"],[8,11,"EX."],[8,12,"QUAD"],[8,13,"ARM LENGTH"],[8,14,"SIGN"],[8,49,"NO. 10"],[8,50,"NO. 8"],[8,51,"NO. 6"],[8,52,"3 COND. NO. 14"],[8,53,"COAX"],[8,54,"3 COND. NO. 20"],[8,55,"SINGLE NO. 14"],[8,56,"5 COND. NO. 14"],[8,57,"15 COND. NO. 14"],[8,58,"25 COND. NO. 14"],[8,59,"NO. 10"],[8,60,"ETHERNET CABLE"]],"merges":["AA7:AA8","AB6:AG6","AB7:AB8","AC7:AC8","AD7:AD8","AE7:AE8","AF7:AF8","AG7:AG8","AH6:AV6","AH7:AH8","AI7:AI8","AJ7:AJ8","AK7:AK8","AL7:AL8","AM7:AM8","AN7:AN8","AO7:AO8","AP7:AP8","AQ7:AQ8","AR7:AR8","AS7:AS8","AT7:AT8","AU7:AU8","AV7:AV8","AW6:BI6","AW7:AW8","AX7:AZ7","B5:BJ5","B6:O6","B7:C8","BA7:BB7","BD7:BG7","BJ6:BJ8","D7:E8","F7:F8","G7:G8","H7:H8","I7:I8","J7:J8","K7:K8","L7:O7","P6:S6","P7:P8","Q7:Q8","R7:R8","S7:S8","T6:W6","T7:T8","U7:U8","V7:V8","W7:W8","X6:AA6","X7:X8","Y7:Y8","Z7:Z8"],"w":[25.4,4.3,13.0,8.0,15.7,9.4,7.6,21.3,10.7,13.0,4.3,13.0,9.4,13.0,32.9,4.3,9.4,13.0,14.3,4.3,9.4,13.0,14.3,4.3,12.9,9.4,13.0,4.3,12.7,13.0,9.4,13.0,34.0,4.3,14.3,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,4.3,9.4,13.0,13.0,11.7,8.7,11.9,11.3,13.0,12.3,13.0,8.6,13.7,57.1]},{"name":"CABINET SCHEDULE","nh":2,"last":33,"cells":[[5,1,"CABINET SCHEDULE"],[6,1,"CABINET LABEL/NAME"],[6,2,"STATION"],[6,4,"OFFSET"],[6,5,"LT/RT"],[6,6,"TYPE"],[6,7,"MODIFY EXISTING CABINET"],[6,8,"MODIFY EXISTING CABINET (SIGNAL)"],[6,9,"REMOVE EXISTING CABINET"],[6,10,"SIGN ISLAND REQ'D"],[6,11,"LOCK"],[6,12,"EX."],[6,13,"CABINET EQUIPMENT"],[6,32,"COMMENTS"],[7,0,"SHEET"],[7,13,"EX."],[7,14,"TRAFFIC ACTUATED CONT."],[7,15,"RAMP METER CONT. (170E)"],[7,16,"LOOP AMP."],[7,17,"VIDEO DET."],[7,18,"FLIR"],[7,19,"CCTV"],[7,20,"DMS/TRAVEL TIME SIGN"],[7,21,"FHES"],[7,22,"VOTR"],[7,23,"CELLULAR TELEMODEM"],[7,24,"RWIS"],[7,25,"HAR"],[7,26,"FLASHING BEACON CONT."],[7,27,"FLASHING BEACON CONT. (WWDWS)"],[7,28,"M.WAVE/RADAR DET. CONT."],[7,29,"M.WAVE EQUIP. CAB."],[7,30,"BATTERY BACKUP SYSTEM (BBS)"],[7,31,"UNINT. POWER SUPPLY (UPS)"]],"merges":["AG6:AG7","B5:AG5","B6:B7","C6:D7","E6:E7","F6:F7","G6:G7","H6:H7","I6:I7","J6:J7","K6:K7","L6:L7","M6:M7","N6:AF6"],"w":[9.1,25.7,8.0,15.7,9.4,7.6,16.7,10.7,13.0,13.0,13.0,13.0,4.3,13.0,12.7,9.7,13.0,13.0,13.0,13.0,14.7,9.7,13.0,14.7,9.7,13.0,12.7,13.0,9.7,13.0,14.7,13.0,57.1]},{"name":"SERVICE PED SCHEDULE","nh":2,"last":16,"cells":[[5,1,"SERVICE PEDESTAL LOCATION SCHEDULE"],[6,1,"SERVICE PEDESTAL LABEL/NAME"],[6,2,"STATION"],[6,4,"OFFSET"],[6,5,"LT/RT"],[6,6,"TYPE"],[6,7,"PEDESTAL WIDTH"],[6,8,"MODIFY EXISTING"],[6,9,"REMOVE EXISTING"],[6,10,"SIGN ISLAND REQ'D"],[6,11,"LOCK"],[6,12,"EX."],[6,13,"OWNERSHIP"],[6,14,"ADDRESS"],[6,15,"COMMENTS"],[7,0,"SHEET"]],"merges":["B5:P5","B6:B7","C6:D7","E6:E7","F6:F7","G6:G7","H6:H7","I6:I7","J6:J7","K6:K7","L6:L7","M6:M7","N6:N7","O6:O7","P6:P7"],"w":[9.1,25.7,8.0,15.7,9.4,7.6,18.7,12.7,13.0,13.0,10.7,13.0,4.3,27.7,40.7,57.1]},{"name":"CCTV SCHEDULE","nh":2,"last":11,"cells":[[5,1,"CCTV SCHEDULE"],[6,1,"NO."],[6,2,"STATION"],[6,4,"OFFSET"],[6,5,"LT/RT"],[6,6,"EX."],[6,7,"POLE NO."],[6,8,"CABINET LABEL/NAME"],[6,9,"ENCODER IP ADDRESS"],[6,10,"COMMENTS"],[7,0,"SHEET"]],"merges":["B5:K5","B6:B7","C6:D7","E6:E7","F6:F7","G6:G7","H6:H7","I6:I7","J6:J7","K6:K7"],"w":[9.1,7.7,8.0,15.7,9.4,7.6,4.3,7.7,25.7,13.0,57.1]},{"name":"DMS SCHEDULE","nh":2,"last":13,"cells":[[5,1,"DMS SCHEDULE"],[6,1,"DMS LABEL/NAME"],[6,2,"STATION"],[6,4,"OFFSET"],[6,5,"LT/RT"],[6,6,"EX."],[6,7,"REMOVE EXISTING"],[6,8,"TYPE"],[6,9,"COLOR"],[6,10,"MAINTENANCE ACCESS"],[6,11,"CABINET LABEL/NAME"],[6,12,"COMMENTS"],[7,0,"SHEET"]],"merges":["B5:M5","B6:B7","C6:D7","E6:E7","F6:F7","G6:G7","H6:H7","I6:I7","J6:J7","K6:K7","L6:L7","M6:M7"],"w":[9.1,25.7,8.0,15.7,9.4,7.6,4.3,10.7,12.7,25.7,13.0,13.0,57.1]},{"name":"RWIS SCHEDULE","nh":2,"last":18,"cells":[[5,1,"RWIS SCHEDULE"],[6,1,"RWIS LABEL/NAME"],[6,2,"STATION"],[6,4,"OFFSET"],[6,5,"LT/RT"],[6,6,"EX."],[6,7,"RWIS FUNCTIONALITY"],[6,17,"COMMENTS"],[7,0,"SHEET"],[7,7,"EX."],[7,8,"SYSTEM CONTROLLER"],[7,9,"ULTRASONIC WIND SPEED AND DIRECTION DET."],[7,10,"TEMP., HUMIDITY, & BAROMETRIC PRESSURE DET."],[7,11,"VISIBILITY DETECTION"],[7,12,"DEEP ROADWAY TEMP. DET. (SUBSURFACE PROBE)"],[7,13,"EMBEDDED SURFACE DET."],[7,14,"NON-INVASIVE SURFACE DET."],[7,15,"PRECIPITATION DET."],[7,16,"AIR QUALITY DET."]],"merges":["B5:R5","B6:B7","C6:D7","E6:E7","F6:F7","G6:G7","H6:Q6","R6:R7"],"w":[9.1,25.7,8.0,15.7,9.4,7.6,4.3,13.0,16.7,13.0,13.0,13.0,13.0,13.0,13.0,13.0,13.0,57.1]},{"name":"LOOP SCHEDULE","nh":2,"last":10,"cells":[[5,1,"LOOP DETECTOR SCHEDULE"],[6,1,"SHEET"],[6,2,"PHASE/ CHANNEL"],[6,4,"EX."],[6,5,"# OF LOOPS"],[6,6,"MOVEMENT"],[6,7,"PREFORMED"],[6,8,"LOOP OPERATION"],[6,9,"COMMENTS"],[7,0,"SHEET"]],"merges":["B5:J5","B6:B7","C6:D7","E6:E7","F6:F7","G6:G7","H6:H7","I6:I7","J6:J7"],"w":[9.1,8.3,5.3,13.0,4.3,8.7,15.7,13.0,40.7,57.1]}];
  // kind -> standard sheet. Signal heads go on their pole's row (SIGNALS (VEHICLE) columns).
  const SHEET = {
    conduit: 'COND SCHED WORKSHEET', pullbox: 'PULL BOX SCHEDULE', lightpole: 'STREET LUMINAIRE SCHEDULE', itspole: 'POLE SCHEDULE',
    signalpole: 'SIGNAL POLE SCHED WORKSHEET', head: 'SIGNAL POLE SCHED WORKSHEET', cabinet: 'CABINET SCHEDULE', pedestal: 'SERVICE PED SCHEDULE',
    cctv: 'CCTV SCHEDULE', dms: 'DMS SCHEDULE', rwis: 'RWIS SCHEDULE', loop: 'LOOP SCHEDULE',
  };
  const TAB = SHEET;
  const TAB_ORDER = TPL.map(t => t.name);
  const tabOf = kind => SHEET[kind] || String(kind).toUpperCase() + ' SCHEDULE';
  const FTCOLS = ['FT NUMBER', 'FT PLAN SHEET', 'FT ALIGNMENT', 'FT STATION - OFFSET', 'FT TYPE', 'FT FROM', 'FT TO', 'FT LENGTH (LF)', 'FT EXISTING',
    'FT GREEN', 'FT REMOVE EXISTING', 'FT PARENT', 'FT COMMENTS', 'FT OTHER PLAN COLUMNS', 'FT OCR CHECK', 'FT BREAKOUT', 'FT NOTES'];
  const CHK = FTCOLS.indexOf('FT OCR CHECK'), BRK = FTCOLS.indexOf('FT BREAKOUT');
  const FTW = [12, 10, 10, 24, 20, 20, 20, 10, 9, 9, 11, 9, 30, 45, 45, 14, 40];
  const FTGROUP = 'FIELD TOOLS (read by the importer; not part of the standard schedule)';
  const QCOLS = ['Discipline', 'Schedule', 'Number', 'Component', 'Count', 'Length (LF)', 'Quantity', 'Unit', 'Bid Item', 'Bid Description', 'Breakout', 'Breakout Description', 'Notes'];
  const LABEL = { lightpole: 'LIGHT POLE', signalpole: 'SIGNAL POLE', head: 'SIGNAL HEAD', itspole: 'ITS POLE', pullbox: 'PULL BOX',
    cabinet: 'CABINET', pedestal: 'SERVICE PEDESTAL', dms: 'DMS', cctv: 'CCTV CAMERA', rwis: 'RWIS STATION', loop: 'LOOP DETECTOR', conduit: 'CONDUIT' };

  const clean = s => String(s == null ? '' : s).replace(/[\u201c\u201d\u2033]|''/g, '"').replace(/[\u2018\u2019\u2032]/g, "'").replace(/\s+/g, ' ').trim();
  const up = s => clean(s).toUpperCase();
  const fmtSta = v => root.FTSched ? root.FTSched.fmtSta(v) : String(v);
  const natCmp = (a, b) => String(a || '').localeCompare(String(b || ''), undefined, { numeric: true, sensitivity: 'base' });

  // A count in a schedule cell: "3", "X" (one), "" (none). NaN when it can't be read.
  function count(v) {
    const t = clean(v);
    if (!t || /^[-\u2013]+$/.test(t)) return 0;
    if (/^X$/i.test(t)) return 1;
    return /^\d+(\.\d+)?$/.test(t) ? +t : NaN;
  }
  function lengthOf(it) {
    if (it.lengthFt != null && isFinite(it.lengthFt)) return +it.lengthFt;
    const h = Object.keys(it.fields || {}).find(k => /^LEN|LENGTH|LIN\.?\s*FT/i.test(k));
    const n = h ? parseFloat(String(it.fields[h]).replace(/[^\d.]/g, '')) : NaN;
    return isFinite(n) ? n : null;
  }
  const singular = g => g.replace(/\bCONDUCTORS\b/, 'CONDUCTOR').replace(/\bCABLES\b/, 'CABLE').replace(/\bCONDUITS\b/, 'CONDUIT').replace(/\bWIRES\b/, 'WIRE');
  // Conduit-run columns that are not pay components
  const NOT_QTY = /^(CON\.?\s*RUN|RUN|NO\.?|FROM|TO|LEN|LENGTH|LIN\.?\s*FT|EX\.?$|EXIST|DIR\.?\s*DRILL|BORE|COMMENT|REMARK|NOTE|REMOVE|MODIFY|SHEET)/;
  const NOTHING = /^(EMPTY|SPARE|NONE|N\/A|-+)$/;

  // Words of the standard's headers: used to join words the plan reader split ("OFFSE T", "ETHERNE T", "LINF T")
  const WORDS = new Set(TPL.flatMap(t => t.cells.flatMap(c => up(c[2]).split(/\s+/))));
  function fixSplit(s) {
    const t = up(s).split(' ').filter(Boolean), out = [];
    for (let i = 0; i < t.length; i++) {
      if (i + 1 < t.length && (t[i + 1].length <= 2 || !WORDS.has(t[i])) && WORDS.has(t[i] + t[i + 1]) && !WORDS.has(t[i + 1]) ) { out.push(t[i] + t[i + 1]); i++; }
      else if (out[out.length - 1] !== t[i]) out.push(t[i]);
    }
    return out.join(' ');
  }
  // Plan columns of a conduit run that are not pay components: circuit / voltage / panel columns, EX. marks
  const NOT_QTY2 = /\b(CIRCUIT|VOLTAGE|CKT|PANEL|PHASE)\b|\bSP\s*#|(^|\s)EX\.?$|COMMENT|REMARK/;
  // Component name from a per-size plan column: CONDUIT 3" -> 3" CONDUIT, POWER GRD #6 / POWER #8 -> #6 / #8 CONDUCTOR
  function compName(h) {
    const s = fixSplit(h); let m;
    if ((m = s.match(/^CONDUIT\s+(?:(PLASTIC|METAL)\s+)?(\d[\d\-\/ ]*"|MULTIDUCT)$/))) return (m[2] === 'MULTIDUCT' ? 'MULTIDUCT' : m[2].replace(/\s+/g, '')) + ' CONDUIT' + (m[1] === 'METAL' ? ' (METAL)' : '');
    if ((m = s.match(/^(?:POWER|GROUND|CONDUCTORS?)\s+(?:(?:GRD|GROUND|PWR|POWER|POW)\s+)?(?:#|NO\.\s*)(\d+(?:\/0)?)$/))) return '#' + m[1] + ' CONDUCTOR';
    return s;
  }

  // Pay components of one item: [{ component, count, length, qty, unit }]. bad: list to collect unreadable cells into.
  function components(it, bad) {
    bad = bad || [];
    const out = [];
    const add = (component, n, unit, length) => {
      const c = up(component); if (!c || !n) return;
      const q = unit === 'LINFT' ? (length != null ? Math.round(n * length * 100) / 100 : null) : n;
      const o = out.find(x => x.component === c && x.unit === unit);
      if (o) { o.count += n; o.qty = o.qty == null || q == null ? null : o.qty + q; } else out.push({ component: c, count: n, length: unit === 'LINFT' ? length : null, qty: q, unit });
    };
    const label = LABEL[it.kind] || up(it.kind);
    // a pole taken down and put up somewhere else is one "remove and reset", at its new place; its heads go with it
    if (it.moved === 'from' || it.moved === 'with') return out;
    if (it.moved === 'to') { add('REMOVE AND RESET ' + label, 1, 'EACH'); return out; }
    if (it.removeExisting || it.remove) add('REMOVAL OF ' + label, 1, 'EACH');
    // a black X under MODIFY EXISTING on an existing item is new work
    const mod = Object.keys(it.fields || {}).find(h => /^MODIFYEXISTING(SERVICE)?$/.test(up(h).replace(/\s+/g, '')) && /^X$/i.test(clean(it.fields[h])));
    if (it.existing && mod && it.greenCells && !it.greenCells.includes(mod)) add('MODIFY ' + label, 1, 'EACH');
    // Existing work has no quantity. On sheets read cell by cell only the green part of a line is existing: the wires
    // of a run in existing conduit, or a new luminaire on an existing pole, still count.
    if (it.remove || (it.existing && !it.exParts && it.lumEx !== false)) return out;
    if (it.kind === 'conduit') {
      const L = lengthOf(it), exIn = i => new Set(((i == null ? it.exParts : (it.exSub || [])[i]) || []).map(fixSplit));
      const lines = (it.sub || []).filter(s => s && Object.keys(s).length);
      // one per line, then what stands for the whole run (cells that aren't split into lines)
      const rest = Object.fromEntries(Object.entries(it.fields || {}).filter(([h]) => !lines.some(s => h in s)));
      [...lines, rest].forEach((r, i) => {
        const groups = new Map(), ex = exIn(i < lines.length ? (it.sub || []).indexOf(r) : null);
        for (const [h0, v] of Object.entries(r)) {
          const h = fixSplit(h0); if (!h || NOT_QTY.test(h) || NOT_QTY2.test(h) || ex.has(h)) continue;
          const m = h.match(/^(.*?)\s*(SIZE|TYPE|QTY\.?|QUANTITY|NO\.|NUMBER|COUNT)$/);
          if (m && m[1]) { const g = groups.get(m[1]) || {}; g[/SIZE|TYPE/.test(m[2]) ? 'what' : 'n'] = v; g.nh = /SIZE|TYPE/.test(m[2]) ? g.nh : h; groups.set(m[1], g); }
          else groups.set(h, { col: true, n: v, nh: h });
        }
        for (const [g, o] of groups) {
          if (o.col) {                                   // one column per size ("2\" CONDUIT") holding a count
            const n = count(o.n); if (isNaN(n)) bad.push(`${g}: "${clean(o.n)}"`); else add(compName(g), n, 'LINFT', L);
            continue;
          }
          const what = up(o.what);
          if (!what || NOTHING.test(what)) continue;
          const n = o.n == null || clean(o.n) === '' ? 1 : count(o.n);
          if (isNaN(n)) { bad.push(`${o.nh}: "${clean(o.n)}"`); continue; }
          const grp = singular(g);
          add(what.includes(grp) ? what : `${what} ${grp}`, n, 'LINFT', L);
        }
      });
      if (it.dirDrill && !it.existing) add('DIRECTIONAL DRILL', 1, 'LINFT', L);
      return out;
    }
    const ty = up(it.type);
    if (it.kind === 'pullbox') add(!ty ? '' : /PULL\s*BOX|VAULT/.test(ty) ? ty : ty + ' PULL BOX', 1, 'EACH');
    else if (it.kind === 'lightpole') { if (!it.existing) add(label + (ty ? ' ' + ty : ''), 1, 'EACH'); if (it.lumType && !it.lumEx) add('LUMINAIRE ' + up(it.lumType), 1, 'EACH'); }
    else {
      // a loop detector line can stand for several loops
      const n = it.kind === 'loop' ? parseInt((Object.entries(it.fields || {}).find(([h]) => /^#\s*OF\s*LOOPS$/i.test(clean(h))) || [])[1], 10) : 1;
      add(label + (ty ? ' ' + ty : ''), n > 0 ? n : 1, 'EACH');
    }
    return out;
  }

  // Nothing new in the item: no quantity but its removal
  const wholeEx = it => !!it.existing && !components(it).some(c => !/^REMOVAL OF /.test(c.component));

  // What should be looked at before exporting (OCR doubts and things that would give wrong quantities)
  function problems(it) {
    const p = [...(it.flags || [])];
    if (it.missing) p.push('not in the latest import');
    if (it.remove || (it.existing && !it.exParts)) return p;
    if (it.kind === 'conduit') {
      const bad = [], c = components(it, bad);
      if (lengthOf(it) == null && !(it.existing && !c.length && !bad.length)) p.push('no length');
      if (bad.length) p.push('quantity unreadable (' + bad.join(', ') + ')');
      else if (!it.existing && !(it.exParts || []).length && !c.some(x => x.component !== 'DIRECTIONAL DRILL')) p.push('no conduit / conductor quantities read');
    }
    if (it.kind === 'pullbox' && !clean(it.type)) p.push('no pull box type');
    return p;
  }

  function staOff(it) {
    const sta = it.sta != null ? fmtSta(it.sta) : '';
    if (!sta) return '';
    const off = it.offAbs != null ? `, ${it.offAbs} ${it.side || ''}`.trimEnd() : '';
    return (it.align ? `"${it.align}" ` : '') + sta + off;
  }
  const COVERED = /STA(TION)?\.?$|OFFSET$|OFF\.?$|LT\s*\/?\s*RT$|^SIDE$|^EX\.?$|^FROM$|^TO$|^LEN|LENGTH|DIR\.?\s*DRILL|COMMENT|REMARK|REMOVE\s*EXISTING/;
  function details(it) {
    const f = Object.entries(it.fields || {}).filter(([h, v]) => clean(v) && !COVERED.test(up(h)) && !(it.kind === 'conduit' && (it.sub || []).length && (it.sub || []).some(s => h in s)));
    const parts = f.map(([h, v]) => `${clean(h)}: ${clean(v)}`);
    const lines = (it.sub || []).filter(s => s && Object.keys(s).length > 0);
    if (lines.length > 1 || (it.kind === 'conduit' && lines.length)) parts.push(...lines.map((s, i) => `Line ${i + 1}: ` + Object.entries(s).map(([h, v]) => `${clean(h)} ${clean(v)}`).join(', ')));
    return parts.join('; ');
  }

  // ── Bid items ──
  // Normalised description: 2" -> 2-INCH, #8 -> NO. 8, 3 1/2 -> 3-1/2
  function norm(s) {
    return up(s).replace(/(\d)\s*(?:"|IN\.?\b|INCH\b)/g, '$1-INCH').replace(/#\s*(\d)/g, 'NO. $1').replace(/\bNO\.?\s*(\d)/g, 'NO. $1')
      .replace(/(\d)[\s-]+(\d\/\d)/g, '$1-$2').replace(/-+INCH/g, '-INCH').replace(/\s+/g, ' ');
  }
  const words = s => norm(s).split(/[^A-Z0-9.\/-]+/).map(w => w.replace(/^[.-]+|[.-]+$/g, '')).filter(w => w.length > 1 || /\d/.test(w));
  // Best bid item for a component, from the project's AEB items [{ bidItem, description, unitMeas }]; null when unsure
  // Plan names the AEB words differently (Bailey, 2026-12-21): RWIS = "Road and Weather ...", removing a service
  // pedestal = "Remove electrical ...", DMS = "Dynamic Message Sign ...". [plan component test, AEB description test]
  const SYN = [[/^MODIFY SERVICE PEDESTAL/, /^MODIFY\w*\b.*\bELECTRICAL SERVICE/], [/\bRWIS\b/, /ROAD AND WEATHER/], [/^REMOV\w*\s+(?:OF\s+)?(?:EXISTING\s+)?SERVICE PEDESTAL/, /REMOV\w*\b.*\bELECTRICAL/],
    [/\bDMS\b/, /DYNAMIC MESSAGE SIGN/]];
  function synonyms(component, bidItems) {
    const c = up(component), out = [];
    for (const [pc, pd] of SYN) if (pc.test(c))
      for (const b of bidItems || []) { if (!b || !b.bidItem || !b.description) continue;
        const d = up(b.description); if (pd.test(d) && /REMOV/.test(d) === /REMOV/.test(c) && !out.includes(b)) out.push(b); }
    return out;
  }
  function suggest(component, unit, bidItems) {
    const c = norm(component), list = (bidItems || []).filter(b => b && b.bidItem && b.description);
    if (!list.length || !c) return null;
    const syn = synonyms(component, list);
    if (syn.length === 1) return syn[0];           // more than one: left for the user to pick from the possible items
    if (syn.length) return null;
    const has = (d, w) => new RegExp('(^|[^0-9A-Z/-])' + w.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&') + '($|[^0-9A-Z/-])').test(d);
    const pick = (ok, avoid) => {
      const hits = list.filter(b => ok(norm(b.description))).sort((a, b) => (avoid(norm(a.description)) - avoid(norm(b.description))) || a.description.length - b.description.length);
      return hits[0] || null;
    };
    const unitOk = b => !b.unitMeas || !unit || (unit === 'LINFT') === /LIN|LF|FT/i.test(b.unitMeas);
    let m;
    if (/REMOV/.test(c)) {
      const what = c.replace(/^REMOVAL OF\s*/, '').replace(/^REMOVE\s*/, '');
      return pick(d => /REMOV/.test(d) && words(what).every(w => d.includes(w)), d => d.length) || null;
    }
    if ((m = c.match(/^(\d+(?:-\d\/\d)?-INCH)\b.*CONDUIT/))) {
      const size = m[1], special = /MULTIDUCT|SPECIAL|HDPE|PVC|STEEL/.exec(c);
      return pick(d => has(d, size) && /CONDUIT/.test(d) && !/REMOV/.test(d), d => (special ? !d.includes(special[0]) : /MULTIDUCT|SPECIAL/.test(d)) ? 1 : 0);
    }
    if ((m = c.match(/^NO\. (\d+)\b.*CONDUCTOR/))) return pick(d => has(d, 'NO. ' + m[1]) && /CONDUCTOR/.test(d) && !/CABLE|REMOV/.test(d), () => 0);
    if ((m = c.match(/^(.*?)\s*PULL BOX/))) {
      const size = m[1].trim();
      return pick(d => /PULL BOX/.test(d) && !/REMOV/.test(d) && (!size || has(d, size)), d => (/MODIFIED/.test(c) ? !/MODIFIED/.test(d) : /MODIFIED/.test(d)) ? 1 : 0);
    }
    // signal cable, "15#14" on the schedules: "15 CONDUCTOR NO. 14 CABLE"
    if ((m = c.match(/^(?:SIGNALS? )?(?:CABLE )?CONDUCTOR (\d+) ?NO\. (\d+)$/))) return pick(d => new RegExp(`^${m[1]}[- ]CONDUCTOR NO\\. ${m[2]}\\b.*CABLE`).test(d), () => 0);
    if (/\bLOOPS?\b.*\bLEAD-IN\b/.test(c)) return pick(d => /\bLEAD-IN\b.*CABLE/.test(d) && /LOOP/.test(d) && !/REMOV/.test(d), () => 0);
    if (/\bETHERNET\b/.test(c) && unit === 'LINFT') return pick(d => /\bETHERNET\b.*CABLE/.test(d) && !/REMOV/.test(d), () => 0);
    // the type letter decides: LUMINAIRE (TYPE B) is not LUMINAIRE, TYPE A
    if (/^LUMINAIRE\b/.test(c) && (m = c.match(/\bTYPE ([A-Z])\b/)) && list.some(b => /^LUMINAIRE\b.*\bTYPE [A-Z]\b/.test(norm(b.description)))) return pick(d => new RegExp(`^LUMINAIRE\\b.*\\bTYPE ${m[1]}\\b`).test(d), () => 0);
    if ((m = c.match(/^LIGHT POLE (?:TYPE )?(\d+[A-Z]?)$/))) { const b = pick(d => new RegExp(`\\bPOLE,? TYPE ${m[1]}\\b`).test(d) && !/REMOV/.test(d), () => 0); if (b) return b; }
    // anything else: most of the component's words in the description, numbers all there, unit agrees
    const cw = words(c); if (!cw.length) return null;
    let best = null, bestS = 0;
    for (const b of list) {
      if (!unitOk(b)) continue;
      const d = norm(b.description), dw = new Set(words(d));
      if (cw.some(w => /\d/.test(w) && !dw.has(w))) continue;
      if (/REMOV/.test(d)) continue;
      const hit = cw.filter(w => dw.has(w)).length, s = hit / Math.max(cw.length, dw.size * 0.75);
      if (s > bestS) { best = b; bestS = s; }
    }
    return bestS >= 0.5 ? best : null;
  }

  // ── Bid item map, saved in setting ftSliExport ({ maps: { projectId: { component: item } }, global: { component: item } }) ──
  // The project's own choice first, then the last choice on any project, then the AEB suggestion.
  function bidItemsOf(contracts) {
    const out = [];
    for (const c of contracts || []) for (const b of c.breakouts || []) for (const it of b.items || []) if (it.bidItem && !out.some(x => x.bidItem === it.bidItem)) out.push(it);
    return out.sort((a, b) => natCmp(a.bidItem, b.bidItem));
  }
  function bidFor(component, unit, bidItems, conf, projId) {
    const m = ((conf || {}).maps || {})[projId] || {}, desc = n => (bidItems.find(b => b.bidItem === n) || {}).description || '';
    if (component in m) { const n = m[component]; return n ? { bidItem: n, description: desc(n), how: 'set' } : null; }
    const g = ((conf || {}).global || {})[component];
    if (g && (!bidItems.length || bidItems.some(b => b.bidItem === g))) return { bidItem: g, description: desc(g), how: 'last' };
    const s = suggest(component, unit, bidItems);
    return s ? { bidItem: s.bidItem, description: s.description, how: 'auto' } : null;
  }
  function setBid(conf, projId, component, v) {
    v = String(v || '').replace(/\s+/g, '').trim();
    conf.maps = conf.maps || {}; (conf.maps[projId] = conf.maps[projId] || {})[component] = v;
    if (v) (conf.global = conf.global || {})[component] = v;
  }

  // Possible bid items for a component that has none: AEB items sharing its words (sizes and numbers count most),
  // unit agreeing, best first. [{ bidItem, description, unitMeas, score }]
  const ABBR = [[/\bBC\b/g, 'BRANCH CABLE'], [/\bCOMP\.?(?=\s|$)/g, 'COMPOSITE'], [/\bETHER\.?(?=\s|$)/g, 'ETHERNET'], [/\bGRD\b/g, 'GROUND'],
    [/\bPWR\b/g, 'POWER'], [/\bFOC\b/g, 'FIBER OPTIC CABLE'], [/\bSMFO\b/g, 'SINGLE MODE FIBER OPTIC'], [/\bMOD\b\.?/g, 'MODIFIED'],
    [/\bLUM'?R\b/g, 'LUMINAIRE'], [/\bPED\.?(?=\s|$)/g, 'PEDESTAL'], [/\bSERV\.?(?=\s|$)/g, 'SERVICE'], [/\bCOND\.?(?=\s|$)/g, 'CONDUCTOR']];
  function candidates(component, unit, bidItems, n) {
    let comp = up(component); for (const [rx, w] of ABBR) comp = comp.replace(rx, w);
    const cw = words(comp); if (!cw.length) return [];
    const removal = /REMOV/.test(norm(comp)), syn = synonyms(component, bidItems), out = [];
    for (const b of bidItems || []) {
      if (!b || !b.bidItem || !b.description) continue;
      const d = norm(b.description), dw = new Set(words(d));
      const isSyn = syn.includes(b);
      if (/REMOV/.test(d) !== removal && !isSyn) continue;
      const unitOk = !b.unitMeas || !unit || (unit === 'LINFT') === /LIN|LF|FT/i.test(b.unitMeas);
      let sc = 0;
      for (const w of cw) if (dw.has(w)) sc += /\d/.test(w) ? 2 : 1;
      if (isSyn) sc += 50;                         // named differently in the AEB (RWIS, DMS, ...): first
      if (!sc) continue;
      if (cw.some(w => /\d/.test(w)) && !cw.some(w => /\d/.test(w) && dw.has(w))) sc -= 1;
      if (!unitOk) sc -= 2;
      if (sc > 0) out.push({ bidItem: b.bidItem, description: b.description, unitMeas: b.unitMeas || '', score: sc });
    }
    return out.sort((a, b) => b.score - a.score || a.description.length - b.description.length).slice(0, n || 4);
  }

  // \u2500\u2500 Workbook (SLI Standard Schedule layout) \u2500\u2500
  function A1(ref) { const m = ref.match(/^([A-Z]+)(\d+)$/); let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return { c: c - 1, r: +m[2] }; }
  function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  // Columns of a standard sheet: { c, path: [group, ..., leaf], leaf, pair: 0/1 for the halves of a two-column header, else -1 }
  const LAYOUT = new Map();
  function layout(name) {
    if (LAYOUT.has(name)) return LAYOUT.get(name);
    const t = TPL.find(x => x.name === name); if (!t) return null;
    const rects = t.merges.map(s => { const [a, b] = s.split(':').map(A1); return { r0: a.r, c0: a.c, r1: b.r, c1: b.c }; });
    const cell = new Map(t.cells.map(([r, c, v]) => [r + ',' + c, v]));
    const at = (r, c) => { const m = rects.find(x => r >= x.r0 && r <= x.r1 && c >= x.c0 && c <= x.c1); return m ? { v: cell.get(m.r0 + ',' + m.c0) || '', id: m } : { v: cell.get(r + ',' + c) || '', id: r + ',' + c }; };
    const top = 6, bot = 5 + t.nh, cols = [];
    for (let c = 1; c < t.last; c++) {
      const path = [], seen = new Set(); let leaf = null;
      for (let r = top; r <= bot; r++) { const x = at(r, c); if (seen.has(x.id)) continue; seen.add(x.id); if (x.v) { path.push(x.v); leaf = x; } }
      const pair = leaf && typeof leaf.id === 'object' && leaf.id.c1 - leaf.id.c0 === 1 && leaf.id.r1 >= bot - 1 ? c - leaf.id.c0 : -1;
      cols.push({ c, path, leaf: path[path.length - 1] || '', pair, full: sq(path.join(' ')), g: sq(path.slice(0, -1).join(' ')), lf: sq(path[path.length - 1] || '') });
    }
    const L = { t, cols, top, bot, sheetCol: t.cells.some(([r, c, v]) => c === 0 && /^SHEET$/i.test(v)) };
    LAYOUT.set(name, L); return L;
  }
  // Header text squashed for comparing: no spaces (the plan reader splits words), NO. 8 = #8, "CKT #" = "CKT"
  const sq = s => up(s).replace(/\bNO\.\s*(?=\d)/g, '#').replace(/#(?!\s*\d)/g, '').replace(/[^A-Z0-9"\/.\-'()&%#]/g, '');
  // Plan header -> standard header words: GRD = GROUND, PWR = POWER, "POWER #8" = POWER > POWER > #8, "CONDUIT 3\"" = CONDUIT > PLASTIC > 3"
  const alias = h => up(h).replace(/\bGRD\b/g, 'GROUND').replace(/\bPWR\b/g, 'POWER').replace(/^POWER\s+(?=#|NO\.)/, 'POWER POWER ')
    .replace(/^CONDUIT\s+(?=\d|MULTI)/, 'CONDUIT PLASTIC ');
  // The standard column for a plan column header (null when the standard has no place for it)
  function matchCol(L, h) {
    const H = sq(alias(h)); if (!H) return null;
    let best = L.cols.find(c => c.leaf && c.full === H);
    if (best) return best;
    let bx = 1e9;
    for (const c of L.cols) {
      if (!c.lf || !H.endsWith(c.lf)) continue;
      const P = H.slice(0, H.length - c.lf.length);
      if (!c.g.includes(P)) continue;
      if (c.g.length - P.length < bx) { best = c; bx = c.g.length - P.length; }
    }
    if (best) return best;
    const leafOnly = L.cols.filter(c => c.path.length === 1 && c.lf.length >= 3 && H.endsWith(c.lf));     // "CABINET EQUIPMENT LOCK" -> LOCK
    return leafOnly.length === 1 ? leafOnly[0] : null;
  }
  // The existing parts of a line that also has new work, in words
  function exNote(it) {
    const l = it.kind === 'conduit' ? [...new Set([...(it.exParts || []), ...(it.exSub || []).flat()].map(fixSplit))].filter(h => !NOT_QTY.test(h) && !NOT_QTY2.test(h))
      : it.existing ? [LABEL[it.kind] || up(it.kind)] : it.lumEx ? ['LUMINAIRE'] : [];
    return l.length ? 'EXISTING: ' + l.join(', ') : '';
  }
  // Plan values of an item; a conduit run's sub-rows (one per conduit / circuit) are added up (counts) or joined (text)
  function planFields(it) {
    const f = { ...(it.fields || {}) }, lines = (it.sub || []).filter(s => s && Object.keys(s).length);
    if (!lines.length) return f;
    for (const k of new Set(lines.flatMap(s => Object.keys(s)))) {
      const vs = lines.map(s => clean(s[k])).filter(v => v && !/^[-\u2013]+$/.test(v));
      f[k] = !vs.length ? '' : vs.every(v => /^\d+(\.\d+)?$/.test(v)) ? String(vs.reduce((a, b) => a + +b, 0)) : [...new Set(vs)].join(', ');
    }
    return f;
  }
  // "0301" -> ["03", "01"], "03a" -> ["03", "a"], anything else -> ["", it]
  function splitNo(no) {
    const s = clean(no); let m;
    if ((m = s.match(/^(\d{1,2})([A-Za-z][\w-]*)$/))) return [m[1], m[2]];
    if ((m = s.match(/^(\d{2})(\d{2,})$/))) return [m[1], m[2]];
    return ['', s];
  }
  const numish = v => { const s = clean(v); return /^\d+(\.\d+)?$/.test(s) && !/^0\d/.test(s) ? +s : s; };

  function rowsFor(items, discipline) {
    const list = items.filter(i => i.schedule === discipline && i.kind !== 'head');
    const tabs = new Map();
    for (const it of list) { const t = tabOf(it.kind); if (!tabs.has(t)) tabs.set(t, []); tabs.get(t).push(it); }
    for (const l of tabs.values()) l.sort((a, b) => natCmp(a.itemNo, b.itemNo));
    return [...tabs.entries()].sort((a, b) => (TAB_ORDER.indexOf(a[0]) + 1 || 99) - (TAB_ORDER.indexOf(b[0]) + 1 || 99));
  }
  // Drawn green on the plan sheet: read as green at import, or (older imports) existing with no X in an EX. column
  const isGreen = it => !!it.green || (!it.greenCells && !!it.existing && !Object.entries(it.fields || {}).some(([h, v]) => /^EX\.?$/i.test(clean(h)) && /^X$/i.test(clean(v))));
  const GREEN = '#008000', CHECK = '#fef3c7';

  // Standard columns of the cells drawn in green, for a line that is only partly green
  function greenCols(it, L, nc) {
    const s = new Set();
    for (const h of it.greenCells || []) {
      if (h === '#') { nc.forEach(c => s.add(c.c)); continue; }
      if (/STATION/.test(h)) { L.cols.filter(c => up(c.leaf) === 'STATION' && c.path.length <= 2).forEach(c => s.add(c.c)); continue; }
      const c = matchCol(L, h); if (c) s.add(c.c);
    }
    return s;
  }
  // One item -> { standard column index -> value } plus the Field Tools block
  function itemCells(it, L, heads, index) {
    const v = new Map(), set = (c, x) => { if (c && x !== '' && x != null && !v.has(c.c)) v.set(c.c, x); };
    const first = rx => L.cols.find(c => rx.test(up(c.leaf)));
    const no = String(it.itemNo || ''), cols = L.cols;
    // number: sheet # | item # (two columns), or a label column
    const nc = cols.filter(c => c.c <= 3 && /^(NO\.|CON\. RUN|PHASE\/? ?CHANNEL)$|LABEL\/NAME/.test(up(c.leaf)));
    if (nc.length === 2 && nc[0].pair === 0) { const [a, b] = splitNo(no); if (a) { set(nc[0], a); set(nc[1], b); } else set(nc[1], no); }
    else if (nc.length) set(nc[0], no);
    const st = cols.filter(c => up(c.leaf) === 'STATION' && c.path.length <= 2);
    if (st.length === 2 && st[0].pair === 0) { set(st[0], it.align ? it.align : ''); set(st[1], it.sta != null ? fmtSta(it.sta) : ''); }
    else if (st.length) set(st[0], staOff(it));
    set(first(/^OFFSET$/), it.offAbs ?? '');
    set(first(/^LT\/RT$/), it.side || '');
    if (it.kind === 'conduit') {
      set(cols.find(c => c.path.length === 1 && up(c.leaf) === 'FROM'), clean(it.from));
      set(cols.find(c => c.path.length === 1 && up(c.leaf) === 'TO'), clean(it.to));
      set(first(/^LEN\.? ?LINFT$/), lengthOf(it) ?? '');
      if (it.dirDrill) set(first(/^DIR\. DRILL$/), 'X');
    } else {
      const ty = cols.find(c => /TYPE$/.test(up(c.leaf)) && !/^LUMINAIRE$|^RRFB$|SIGNALS|^LUMINAIRE/.test(up(c.path[0] || '')) );
      set(ty, clean(it.type));
      if (it.lumType) set(cols.find(c => up(c.path[0]) === 'LUMINAIRE' && up(c.leaf) === 'TYPE'), clean(it.lumType));
    }
    if (it.existing) set(first(/^EX\.$/), 'X');
    if (it.removeExisting || it.remove) set(cols.find(c => /^REMOVE EXISTING/.test(up(c.leaf)) && !/LUM/.test(up(c.leaf))), 'X');
    set(first(/^COMMENTS$/), clean(it.comments));
    // signal heads: SIGNALS (VEHICLE) quad / mount / type, one value per head
    if (heads && heads.length) for (const k of ['QUAD', 'MOUNT', 'TYPE']) {
      const c = cols.find(x => /^SIGNALS \(VEHICLE\)$/.test(up(x.path[0])) && up(x.leaf) === k);
      set(c, heads.map(h => clean(k === 'TYPE' ? h.type || (h.fields || {}).TYPE : (h.fields || {})[k])).filter(Boolean).join(', '));
    }
    // everything else the plan has, by header
    const other = [];
    for (const [h, x] of Object.entries(planFields(it))) {
      if (!clean(x) || /^[-\u2013]+$/.test(clean(x))) continue;
      const c = matchCol(L, h);
      if (c) { if (!v.has(c.c)) v.set(c.c, numish(x)); }
      else if (!/^(STATION|OFFSET|LT\/?RT|SIDE|FROM|TO|COMMENTS?)$/.test(sq(h))) other.push(`${fixSplit(h)}: ${clean(x)}`);
    }
    if (L.sheetCol) v.set(0, (it.source && it.source.sheet) || it.sheet || '');
    else v.set(0, index);
    const whole = wholeEx(it);
    if (!whole && !isGreen(it)) { const ex = exNote(it); if (ex) other.push(ex); }
    const p = problems(it), L2 = it.kind === 'conduit' ? lengthOf(it) : (it.lengthFt ?? null);
    const ft = [no, (it.source && it.source.sheet) || it.sheet || '', it.align || '', staOff(it), clean([it.type, it.lumType].filter(Boolean).join(' / ')),
      clean(it.from), clean(it.to), L2 ?? '', whole ? 'X' : '', isGreen(it) ? 'X' : '', it.removeExisting || it.remove ? 'X' : '',
      it.parentNo || '', clean(it.comments), other.join('; '), p.join('; '), '', ''];
    return { v, ft, p, nc };
  }

  function standardSheet(name, list, discipline, items, parts, quiet, notes) {
    const L = layout(name), t = L.t, gap = t.last + 1, rows = [];
    for (let r = 0; r < L.bot; r++) rows.push([]);
    for (const [r, c, x] of t.cells) rows[r - 1][c] = x;
    rows[L.top - 1][gap] = FTGROUP;
    FTCOLS.forEach((h, i) => { rows[L.bot - 1][gap + i] = h; });
    list.forEach((it, i) => {
      const heads = it.kind === 'signalpole' ? items.filter(h => h.kind === 'head' && h.schedule === discipline && (h.parentId === it.id || (!h.parentId && h.parentNo === it.itemNo))) : null;
      const { v, ft, p, nc } = itemCells(it, L, heads, i + 1), g = isGreen(it), color = g ? GREEN : undefined, part = g ? new Set() : greenCols(it, L, nc);
      // quiet(item): breakout of a line with no quantity, from the lines around it (FTBreak.quietLines)
      // breakouts of the item's quantities (and of a pole's signal heads), "01, 03" when there is more than one
      if (notes) ft[BRK + 1] = notes(it);
      if (parts) ft[BRK] = [...new Set([it, ...(heads || [])].flatMap(o => components(o).flatMap(c => parts(o, c).map(b => b.no))))].sort(natCmp).join(', ') || (quiet ? quiet(it) : '');
      const row = [];
      for (const [c, x] of v) row[c] = color || part.has(c) || (p.length && nc.some(n => n.c === c)) ? { v: x, color: color || (part.has(c) ? GREEN : undefined), bold: nc.some(n => n.c === c), fill: p.length && nc.some(n => n.c === c) ? CHECK : undefined } : x;
      ft.forEach((x, k) => { const fill = p.length && (k === 0 || (k === CHK && x)) ? CHECK : undefined; row[gap + k] = color || fill || k === 0 ? { v: x, color, fill, bold: k === 0 } : x; });
      rows.push(row);
    });
    for (const r of rows) for (let c = 0; c < r.length; c++) if (r[c] === undefined) r[c] = null;
    const merges = t.merges.concat([`${colName(gap)}${L.top}:${colName(gap + FTCOLS.length - 1)}${L.top}`]);
    return { name, rows, head: L.bot, headFrom: 5, merges, widths: t.w.concat([3], FTW) };
  }

  // skip: components to leave out (e.g. DIRECTIONAL DRILL when it is not its own bid item on the project)
  // notes: item -> text of the Notes columns (FTOverlap.noteOf: on which other schedules it is)
  // parts: (item, component) -> [{ no, desc, q }], the item's AEB breakouts (FTBreak.partsOf). A quantity split over several
  // breakouts gives one line per breakout, each with its share of the quantity.
  function quantityLines(items, discipline, bid, skip, parts) {
    const out = [];
    const list = items.filter(i => i.schedule === discipline).sort((a, b) => (TAB_ORDER.indexOf(tabOf(a.kind)) - TAB_ORDER.indexOf(tabOf(b.kind))) || natCmp(a.itemNo, b.itemNo));
    for (const it of list) {
      // signal heads are paid with their pole: their lines go under the pole's number
      const no = it.kind === 'head' ? (it.parentNo || it.itemNo) : it.itemNo;
      for (const c of components(it)) {
        if ((skip || []).includes(c.component)) continue;
        const l = { item: it, discipline, schedule: tabOf(it.kind), number: String(no || ''), ...c, green: isGreen(it), bid: (bid || {})[c.component] || null, breakout: '', breakoutDesc: '' };
        const ps = parts ? parts(it, c) : [];
        if (!ps.length) out.push(l);
        for (const p of ps) out.push({ ...l, qty: ps.length > 1 ? p.q : l.qty, breakout: p.no, breakoutDesc: p.desc });
      }
    }
    return out;
  }
  function sheets(items, discipline, meta, bid) {
    const groups = new Map(rowsFor(items, discipline)), out = [];
    for (const name of TAB_ORDER) out.push(standardSheet(name, groups.get(name) || [], discipline, items, meta && meta.parts, meta && meta.quiet, meta && meta.notes));
    const q = quantityLines(items, discipline, bid, meta && meta.skip, meta && meta.parts);
    out.push({ name: 'QUANTITIES', rows: [QCOLS].concat(q.map(l => [l.discipline, l.schedule, { v: l.number, bold: true, color: l.green ? GREEN : undefined }, l.component, l.count, l.length ?? '', l.qty ?? '', l.unit,
      l.bid && l.bid.bidItem ? (/^\d+$/.test(String(l.bid.bidItem).replace(/\s+/g, '')) ? +String(l.bid.bidItem).replace(/\s+/g, '') : String(l.bid.bidItem)) : '',
      l.bid ? l.bid.description || '' : '', l.breakout, l.breakoutDesc, meta && meta.notes ? meta.notes(l.item) : ''])) });
    const n = items.filter(i => i.schedule === discipline), chk = n.filter(i => problems(i).length).length;
    out.push({ name: 'INFO', rows: [['Field', 'Value'], ['Format', FORMAT], ['Discipline', discipline], ['Project', (meta && meta.project) || ''],
      ['Contract No.', (meta && meta.contractNo) || ''], ['NDOT EA', (meta && meta.ea) || ''], ['Exported', (meta && meta.at) || new Date().toLocaleString()],
      ['Items', n.length], ['Items still to check', chk], ['Layout', 'SLI Standard Schedule v4.1'], ['Tabs', TAB_ORDER.join(', ')]] });
    // The SLI structure list (FTBreak.sliTabs) goes last, on tabs of its own: it holds much of the same work as the schedules
    const list = (meta && meta.list) || [];
    if (list.length) out[out.length - 1].rows.push(['Structure List Rows', list[0].rows.length - 1], ['Structure List Tabs', list.map(s => s.name).join(', ')], ['Structure List Note', 'Covers all SLI work and repeats the schedules. Do not add it to QUANTITIES.']);
    out.push(...list);
    if (meta && meta.project) for (const s of out.slice(0, TAB_ORDER.length)) s.rows[3][1] = { v: meta.project, bold: true };
    return out;
  }

  root.FTSli = { FORMAT, DISCIPLINES, TAB, TAB_ORDER, TPL, FTCOLS, QCOLS, tabOf, components, compName, problems, staOff, details, norm, suggest, bidItemsOf, bidFor, setBid, candidates, synonyms, rowsFor,
    quantityLines, sheets, lengthOf, isGreen, wholeEx, exNote, layout, matchCol, splitNo, fixSplit };
})(typeof window !== 'undefined' ? window : globalThis);
