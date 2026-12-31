import React, { useMemo } from 'react';
import { onlineBooking } from '../services/onlineBooking';
import BookingForm from './BookingForm';

/** The page customers open from a booking link: /book/:slug */
export default function BookingPage({ slug }: { slug: string }) {
  const source = useMemo(() => onlineBooking(slug), [slug]);
  return <BookingForm source={source} />;
}
