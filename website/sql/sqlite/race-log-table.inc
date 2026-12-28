<?php
return array(

"DROP TABLE IF EXISTS RaceLog",
"CREATE TABLE RaceLog ("
."  seq     INTEGER PRIMARY KEY,"
."  tstamp  DATETIME,"
."  kind    VARCHAR(40),"
."  roundid INTEGER,"
."  heat    INTEGER,"
."  detail  VARCHAR(250)"
."  )",
);
?>
