# ITI Dashboard

## What is this

This is a web dashboard serving the ITI building in PortSaid, a staff member should be able to reserve/dedicate rooms and labs for a certain time and be able to view them. Additionally, it allows students to submit reservation applications, including details on the purpose, date, time, and duration

### The Scope

- User authentication and role-based access for staff, students, and administrators.
- Room inventory management for a three-floor building with various room types (e.g., session rooms, labs, student workshops).
- Reservation functionalities, including direct booking for staff and application submission for students with approval workflows.
- Dashboard views for availability checking, personal reservations, and administrative oversight.
- Basic reporting and notifications for reservations.

## Tech stack

### Frontend

- React
- TypeScript
- Nextjs

### Backend

- .NET

there will be no framework used, hence, this project uses the "Service(business logic) -> Controller" API design

## Repo Structure

This is a monorepo
Two main directories you should work on, Client (representing Frontend), Server (representing Backend)

## How to Contribute

Enactus Tech committee values contributions, however, these are rough guidelines on how your work should be submitted on this project.

1. clone the project `git clone https://github.com/enactus-portsaid/room-reservation-dashboard`

2. open a branch for your work
  `git checkout -b feat-dsdsd`
3. commit your changes

- commit every checkpoint, don't wait for days to commit.

4. push your changes on your branch

- you DON'T force push your commits

5. open a pull request

## Reviews

After you open your PR, You should expect a code review within a span of 3 days. There is NO problem in committing AI-Generated code, however, the code review will test your understanding of your code, so the reviewer will expect high understanding of the code you submitted, Submitting code you don't understand or is bug-prone will affect your KPIs
