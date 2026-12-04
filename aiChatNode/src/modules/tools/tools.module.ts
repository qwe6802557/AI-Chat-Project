import { Module } from '@nestjs/common';
import { CreditsModule } from '../credits/credits.module';
import { FilesModule } from '../files/files.module';
import { WebSearchModule } from '../web-search/web-search.module';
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
import { SpreadsheetWorkspaceService } from './services/spreadsheet-workspace.service';
import { PresentationRendererService } from './services/presentation-renderer.service';
import { PresentationVisualService } from './services/presentation/presentation-visual.service';
import { PresentationBrandService } from './services/presentation/presentation-brand.service';

@Module({
  imports: [WebSearchModule, FilesModule, CreditsModule],
  controllers: [ToolsController],
  providers: [
    ToolRegistryService,
    SpreadsheetWorkspaceService,
    PresentationRendererService,
    PresentationVisualService,
    PresentationBrandService,
    CodeInterpreterPlugin,
    WebSearchPlugin,
    UrlFetcherPlugin,
    CalculatorPlugin,
    WeatherPlugin,
    ClockCalendarPlugin,
    SpreadsheetInspectorPlugin,
    SpreadsheetQueryPlugin,
    PresentationGeneratorPlugin,
  ],
  exports: [
    ToolRegistryService,
    SpreadsheetWorkspaceService,
    PresentationRendererService,
    PresentationVisualService,
    PresentationBrandService,
  ],
})
export class ToolsModule {}
