const createCRUDController = require('../../../middlewaresControllers/createCRUDController');
const methods = createCRUDController('Team');

const mine = require('./mine');

methods.mine = mine;
// Team Leader builds their own team from Sales › User Management (2026-12-29)
const leaderTeam = require('./leaderTeam');
methods.myPool = leaderTeam.myPool;
methods.myAdd = leaderTeam.myAdd;
methods.myRemove = leaderTeam.myRemove;

module.exports = methods;
