import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { MY_PLACES_SESSION_HEADER, myPlacesCodeSchema, myPlacesSignInSchema, myPlaceUpdateSchema } from '@wasly/shared';
import { ZodPipe } from '../common/zod-pipe';
import { MyPlacesService } from './my-places.service';

/** "مواقعي": the customer's saved places, without an app account. */
@Controller('public/places')
export class MyPlacesController {
  constructor(private readonly my: MyPlacesService) {}

  @Post('code')
  @HttpCode(200)
  code(@Body(new ZodPipe(myPlacesCodeSchema)) body: z.output<typeof myPlacesCodeSchema>) {
    return this.my.sendCode(body.phone);
  }

  @Post('session')
  @HttpCode(200)
  signIn(@Body(new ZodPipe(myPlacesSignInSchema)) body: z.output<typeof myPlacesSignInSchema>) {
    return this.my.signIn(body);
  }

  @Get()
  async list(@Headers(MY_PLACES_SESSION_HEADER) s?: string) {
    return this.my.list(await this.my.phoneOf(s));
  }

  @Patch(':id')
  async update(
    @Headers(MY_PLACES_SESSION_HEADER) s: string | undefined,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(myPlaceUpdateSchema)) body: z.output<typeof myPlaceUpdateSchema>,
  ) {
    return this.my.update(await this.my.phoneOf(s), id, body);
  }

  @Delete(':id/tips/:tipId')
  async deleteTip(@Headers(MY_PLACES_SESSION_HEADER) s: string | undefined, @Param('id', ParseUUIDPipe) id: string, @Param('tipId', ParseUUIDPipe) tipId: string) {
    return this.my.deleteTip(await this.my.phoneOf(s), id, tipId);
  }

  @Delete(':id')
  async remove(@Headers(MY_PLACES_SESSION_HEADER) s: string | undefined, @Param('id', ParseUUIDPipe) id: string) {
    return this.my.remove(await this.my.phoneOf(s), id);
  }

  /** Delete everything kept for this phone. */
  @Delete()
  async forgetAll(@Headers(MY_PLACES_SESSION_HEADER) s?: string) {
    return this.my.forgetAll(await this.my.phoneOf(s), s!);
  }
}
