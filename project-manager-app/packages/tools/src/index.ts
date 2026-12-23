// Core
export * from "./core/types.js";
export * from "./core/extended-metrics.js";
export * from "./core/labor-engine.js";
export * from "./core/restoration-estimate.js";
export * from "./core/restoration-modes.js";
export * from "./core/restoration-reference-yields.js";
export * from "./core/restoration-schedule.js";
export * from "./core/restoration-crew.js";
export * from "./core/material-engine.js";
export * from "./core/validation-engine.js";
export * from "./core/risk-engine.js";
export * from "./core/cost-engine.js";
export * from "./core/milestone-engine.js";
export * from "./core/evidence-engine.js";
export * from "./core/export-engine.js";

// Business
export * from "./business/quote-engine.js";
export * from "./business/escrow-engine.js";
export * from "./business/milestone-builder.js";
export * from "./business/evidence-builder.js";
export * from "./business/change-order-engine.js";
export * from "./business/dispute-risk-engine.js";

// Trade engines
export { calculateConcrete, runConcreteEngine } from "./trades/concrete/concrete.engine.js";
export type { ConcreteInput } from "./trades/concrete/concrete.engine.js";
export { calculateElectrical, runElectricalEngine } from "./trades/electrical/electrical.engine.js";
export type { ElectricalInput } from "./trades/electrical/electrical.engine.js";
export {
  calculateConduitOffset,
  assertBenderVerifiedForMarking,
  InvalidConduitOffsetInputError,
  UnverifiedBenderError,
} from "./trades/electrical/conduit-offset.engine.js";
export type {
  ConduitOffsetInput,
  ConduitOffsetResult,
  BenderProfile,
  BenderVerification,
} from "./trades/electrical/conduit-offset.engine.js";
export { calculateRoofing, runRoofingEngine } from "./trades/roofing.engine.js";
export type { RoofingInput, ShingleType } from "./trades/roofing.engine.js";
export { calculatePlumbing, runPlumbingEngine } from "./trades/plumbing.engine.js";
export type { PlumbingInput, PipeType, WaterHeaterType, PlumbingScope } from "./trades/plumbing.engine.js";
export { calculateHvac, runHvacEngine } from "./trades/hvac.engine.js";
export type { HvacInput, HvacSystemType, DuctworkScope } from "./trades/hvac.engine.js";
export { calculatePainting, runPaintingEngine } from "./trades/painting.engine.js";
export type { PaintingInput } from "./trades/painting.engine.js";
export { calculateDrywall, runDrywallEngine } from "./trades/drywall.engine.js";
export type { DrywallInput } from "./trades/drywall.engine.js";
export { calculateFlooring, runFlooringEngine } from "./trades/flooring.engine.js";
export type { FlooringInput, FlooringType } from "./trades/flooring.engine.js";
export { calculateCarpentry, runCarpentryEngine } from "./trades/carpentry.engine.js";
export type { CarpentryInput, CarpentryProjectType, WoodMaterial, FinishType, Complexity } from "./trades/carpentry.engine.js";
export { calculateTile, runTileEngine } from "./trades/tile.engine.js";
export type { TileInput } from "./trades/tile.engine.js";
export { calculateWindowsDoors, runWindowsDoorsEngine } from "./trades/windows-doors.engine.js";
export type { WindowsDoorsInput, WindowInstallType } from "./trades/windows-doors.engine.js";
export { calculateInsulation, runInsulationEngine } from "./trades/insulation.engine.js";
export type { InsulationInput, InsulationType, InsulationAccess } from "./trades/insulation.engine.js";
export { calculateDemolition, runDemolitionEngine } from "./trades/demolition.engine.js";
export type { DemolitionInput, DemoType, DemoDifficulty } from "./trades/demolition.engine.js";
export { calculateMasonry, runMasonryEngine } from "./trades/masonry.engine.js";
export type { MasonryInput, MasonryUnitType } from "./trades/masonry.engine.js";
export { calculateDeck, runDeckEngine } from "./trades/deck.engine.js";
export type { DeckInput, DeckMaterial } from "./trades/deck.engine.js";
export { calculateFencing, runFencingEngine } from "./trades/fencing.engine.js";
export type { FencingInput, FenceMaterial } from "./trades/fencing.engine.js";
export { calculateLandscaping, runLandscapingEngine } from "./trades/landscaping.engine.js";
export type { LandscapingInput, DrainageType, SoilType } from "./trades/landscaping.engine.js";
export { calculateProjectManager, runProjectManagerEngine } from "./trades/project-manager.engine.js";
export type { ProjectManagerInput } from "./trades/project-manager.engine.js";
export { calculateLabor, runLaborEngine } from "./trades/labor.engine.js";
export type { LaborInput } from "./trades/labor.engine.js";
export { calculateSolar, runSolarEngine } from "./trades/solar.engine.js";
export type { SolarInput, SolarRoofType, SolarInverter } from "./trades/solar.engine.js";
export { calculateBathroomRemodel, runBathroomEngine } from "./trades/bathroom.engine.js";
export type { BathroomInput } from "./trades/bathroom.engine.js";
export { calculateKitchenRemodel, runKitchenEngine } from "./trades/kitchen.engine.js";
export type { KitchenInput } from "./trades/kitchen.engine.js";
export { calculateCleaning, runCleaningEngine } from "./trades/cleaning.engine.js";
export type { CleaningInput } from "./trades/cleaning.engine.js";
export { calculateSiding, runSidingEngine } from "./trades/siding.engine.js";
export type { SidingInput, SidingMaterial } from "./trades/siding.engine.js";

// Materials calculator (skill: materiales-obra)
export { calculateMaterials, MaterialsCalculatorError } from "./materials/materials-calculator.js";
export type {
  MaterialsCategory,
  MaterialQuantity,
  MaterialsEstimate,
  MaterialsInput,
  MaterialsPaintingInput,
  MaterialsDrywallInput,
  MaterialsFlooringInput,
  MaterialsConcreteInput,
  MaterialsLumberInput,
  MaterialsMulchInput,
} from "./materials/materials-calculator.js";
export * from "./core/restoration-planning.js";
export * from "./core/restoration-service.js";
