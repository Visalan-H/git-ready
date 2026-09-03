// caching connections here makes our server reuse the same connections on warm invocations

const mongoose = require('mongoose');

let connection;

const MAX_POOL_SIZE = 5;
const SERVER_SELECTION_TIMEOUT_MS = 5000;

function connect() {
    if (!connection) {
        connection = mongoose
            .connect(process.env.MONGODB_URI, {
                maxPoolSize: MAX_POOL_SIZE,
                serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS,
            })
            .catch((err) => {
                connection = undefined;
                throw err;
            });
    }

    return connection;
}

module.exports = connect;
