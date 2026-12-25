import { Module, forwardRef } from '@nestjs/common';
import { CloudNotesIntegrationModule } from '../cloud-notes-integration/cloud-notes-integration.module';
import { CreditsModule } from '../credits/credits.module';
import { FilesModule } from '../files/files.module';
import { WebSearchModule } from '../web-search/web-search.module';
import { PresentationToolsController } from './presentation-tools.controller';
import { ToolsController } from './tools.controller';
import { ToolRegistryService } from './tools.registry.service';
import { CodeInterpreterPlugin } from './plugins/code-interpreter.plugin';
import { WebSearchPlugin } from './plugins/web-search.plugin';
import { UrlFetcherPlugin } from './plugins/url-fetcher.plugin';
import { CalculatorPlugin } from './plugins/calculator.plugin';
import { WeatherPlugin } from './plugins/weather.plugin';
import { ClockCalendarPlugin } from './plugins/clock-calendar.plugin';
import { SpreadsheetInspectorPlugin } from './plugins/spreadsheet-inspector.plugin';
import { SpreadsheetQueryPlugin } from './plugins/spreadsheet-query.plugin';
import { PresentationGeneratorPlugin } from './plugins/presentation-generator.plugin';
import { CloudNotesReadGraphPlugin } from './plugins/cloud-notes-read-graph.plugin';
import { SpreadsheetWorkspaceService } from './services/spreadsheet-workspace.service';
import { PresentationRendererService } from './services/presentation-renderer.service';
import { PresentationVisualService } from './services/presentation/presentation-visual.service';
import { PresentationBrandService } from './services/presentation/presentation-brand.service';
import { PresentationBrandFacadeService } from './services/presentation/presentation-brand-facade.service';
import { PresentationRevisualService } from './services/presentation/presentation-revisual.service';
import { PresentationWorkbenchService } from './services/presentation/presentation-workbench.service';

@Module({
  imports: [
    WebSearchModule,
    FilesModule,
    CreditsModule,
    forwardRef(() => CloudNotesIntegrationModule),
  ],
  controllers: [ToolsController, PresentationToolsController],
  providers: [
    ToolRegistryService,
    SpreadsheetWorkspaceService,
    PresentationRendererService,
    PresentationVisualService,
    PresentationBrandService,
    PresentationBrandFacadeService,
    PresentationRevisualService,
    PresentationWorkbenchService,
    CodeInterpreterPlugin,
    WebSearchPlugin,
    UrlFetcherPlugin,
    CalculatorPlugin,
    WeatherPlugin,
    ClockCalendarPlugin,
    SpreadsheetInspectorPlugin,
    SpreadsheetQueryPlugin,
    PresentationGeneratorPlugin,
    CloudNotesReadGraphPlugin,
  ],
  exports: [
    ToolRegistryService,
    SpreadsheetWorkspaceService,
    PresentationRendererService,
    PresentationVisualService,
    PresentationBrandService,
    PresentationBrandFacadeService,
    PresentationRevisualService,
    PresentationWorkbenchService,
  ],
})
export class ToolsModule {}
