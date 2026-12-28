<?php

return array(

"DROP TABLE RaceLog",
"CREATE TABLE RaceLog ("
."  seq     COUNTER,"
."  tstamp  DATETIME,"
."  kind    VARCHAR(40),"
."  roundid INTEGER,"
."  heat    INTEGER,"
."  detail  VARCHAR(250)"
."  )",

"CREATE UNIQUE INDEX PrimaryKey"
."  ON RaceLog (seq)"

);

?>
