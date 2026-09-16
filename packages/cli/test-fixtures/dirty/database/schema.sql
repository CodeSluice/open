-- DELIBERATELY BAD — dirty SQL fixture.
-- Vector #61: users table has no REFERENCES; Vector #23: no index on FK col;
-- Vector #67: hard DELETE without soft-delete column.
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL
);

CREATE TABLE orders (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id),
    total NUMERIC
);

-- Vector #61: dangling FK-style column with no REFERENCES anywhere on this table
CREATE TABLE addresses (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL,
    street TEXT
);

DELETE FROM orders;
DELETE FROM users;
