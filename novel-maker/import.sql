BEGIN IMMEDIATE;
INSERT INTO scenes SELECT 0,'',json_extract(payload,'$.summary') FROM seed;
INSERT INTO work SELECT json_extract(payload,'$.title') FROM seed;
CREATE TEMP VIEW entries AS SELECT j.value AS item FROM seed,json_each(payload,'$.facts') j;
INSERT INTO facts SELECT item->>0,item->>1,item->>2,item->>3,item->>4,0 FROM entries;
INSERT INTO evidence SELECT item->>0,item->>2,0,item->>5,item->>6,item->>7,item->>8 FROM entries;
COMMIT;
