export type SeedModelCategory = 'chat' | 'image' | 'video' | 'voice';

export interface SeedSummary {
  createdProviders: number;
  skippedProviders: number;
  createdModels: number;
  skippedModels: number;
}

export interface ProviderSeedSpec {
  name: string;
  description: string;
  website: string;
}

export interface ModelSeedSpec {
  modelId: string;
  modelName: string;
  description: string;
  inputPrice?: number;
  outputPrice?: number;
  contextLength?: number;
  maxOutput?: number;
  availability?: number;
  tps?: number;
  billingMode?: string;
  creditCost?: number;
  sortOrder?: number;
  isActive?: boolean;
  category?: SeedModelCategory;
  supportsVision?: boolean;
}

export interface ProviderSeedGroup {
  provider: ProviderSeedSpec;
  models: ReadonlyArray<ModelSeedSpec>;
}
