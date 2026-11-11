import * as dotenv from 'dotenv';
dotenv.config();

const config = {
  Wait_time: parseInt(process.env.WAIT_TIME ?? '30000'),
  UsernameAuto: process.env.USERNAME_AUTO ?? '',
  PasswordAuto: process.env.PASSWORD_AUTO ?? '',
  BaseUrl: process.env.BASE_URL ?? '',
};

export default config;
