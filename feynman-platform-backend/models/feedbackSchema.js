const mongoose = require('mongoose');
const score = { type: Number, min: 0, max: 100, validate: Number.isInteger };
module.exports = new mongoose.Schema({
  polishedText: { type: String, required: true, maxlength: 20000 },
  evaluation: { type: String, required: true, maxlength: 4000 },
  strengths: [String], weaknesses: [String],
  score: { ...score, required: true },
  dimensionScores: { type: new mongoose.Schema({ accuracy: score, completeness: score, logic: score, fluency: score }, { _id: false }), default: undefined }
}, { _id: false });
