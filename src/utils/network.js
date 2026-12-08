const os = require('os');
const { PORT } = require('../config');

/**
 * Helper to display all available local network IP addresses for the dashboard server.
 */
function displayAllLocalIPv4(protocol = 'http') {
    const interfaces = os.networkInterfaces();
    console.log('\n📡 --- Available Network Dashboards ---');

    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                console.log(`➡️  ${name}: ${protocol}://${iface.address}:${PORT}`);
            }
        }
    }
    console.log(`➡️  Localhost: ${protocol}://localhost:${PORT}`);
    console.log('--------------------------------------\n');
}

module.exports = {
    displayAllLocalIPv4
};
