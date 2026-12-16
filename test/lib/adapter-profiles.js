'use strict';

const registry = require('../../lib/adapter-registry.json');
const { profiles, excluded } = require('./adapter-profiles.json');

function resolve(name) {
    if (name === undefined || name === '') { name = 'sqlite'; }
    if (typeof name !== 'string') { throw new TypeError('CAMINTE_DRIVER must be a string'); }
    const input = name.toLowerCase();
    // A named profile wins: MariaDB has its own server, despite sharing mysql.
    if (Object.hasOwn(profiles, input)) { return input; }
    const adapter = Object.keys(registry).find(key => key === input || registry[key].aliases.includes(input));
    if (adapter) {
        const profile = Object.keys(profiles).find(key => profiles[key].adapter === adapter);
        if (profile) { return profile; }
        throw new Error('CAMINTE_DRIVER "' + name + '" is not configured: ' + excluded[adapter]);
    }
    throw new Error('Unknown CAMINTE_DRIVER "' + name + '". Test profiles: ' + Object.keys(profiles).join(', '));
}

function integrationMatrix() {
    const services = new Map();
    for (const [name, profile] of Object.entries(profiles)) {
        if (profile.suite !== 'integration') { continue; }
        if (!services.has(profile.service)) {
            services.set(profile.service, { name: profile.service, services: profile.service, drivers: [] });
        }
        const leg = services.get(profile.service);
        leg.drivers.push(name);
        if (profile.init) { leg.init = profile.init; }
    }
    return { include: [...services.values()].map(leg => ({ ...leg, drivers: leg.drivers.join(' ') })) };
}

module.exports = { profiles, excluded, resolve, integrationMatrix };
