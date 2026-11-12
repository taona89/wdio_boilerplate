import * as dotenv from 'dotenv';
dotenv.config();

const config = {
  Wait_time: parseInt(process.env.WAIT_TIME ?? '30000'),
  UsernameAuto: process.env.USERNAME_AUTO ?? '',
  PasswordAuto: process.env.PASSWORD_AUTO ?? '',
  BaseUrl: process.env.BASE_URL || 'https://www.saucedemo.com',
  // Max % of pixels allowed to differ in screenshot comparisons (0 = pixel-exact)
  VisualTolerance: parseFloat(process.env.VISUAL_TOLERANCE ?? '0'),
};

export default config;
