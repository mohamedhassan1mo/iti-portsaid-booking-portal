# Software Requirements Specification (SRS) for ITI Room Reservation Dashboard

## 1. Introduction

### 1.1 Purpose
The purpose of this SRS is to define the functional and non-functional requirements for the ITI Room Reservation Dashboard, a web-based platform designed to facilitate room reservations within the Information Technology Institute (ITI) building. The system aims to enable staff members to reserve rooms efficiently for various purposes such as sessions, interviews, and workshops. Additionally, it allows students to submit reservation applications, including details on the purpose, date, time, and duration. The platform will streamline the reservation process, reduce conflicts, and ensure a smooth user experience. This document serves as a contract between stakeholders, developers, and testers to guide the development of a Minimum Viable Product (MVP) with potential for future enhancements.

### 1.2 Scope
The ITI Room Reservation Dashboard will cover:
- User authentication and role-based access for staff, students, and administrators.
- Room inventory management for a two-floor building with various room types (e.g., session rooms, interview rooms, student workshops).
- Reservation functionalities, including direct booking for staff and application submission for students with approval workflows.
- Dashboard views for availability checking, personal reservations, and administrative oversight.
- Basic reporting and notifications for reservations.

The system will be developed as a web application, emphasizing intuitive user interfaces for a great user experience.

### 1.3 Overview
This SRS is organized as follows: Section 2 provides an overall description of the product. Section 3 details specific requirements, including functional and non-functional aspects. Appendices include supporting diagrams and data models.

## 2. Overall Description

### 2.1 Product Perspective
The ITI Room Reservation Dashboard addresses the need for an efficient, centralized system to manage room usage in the ITI building, replacing manual processes like email requests or spreadsheets that are prone to errors and conflicts. It builds on similar reservation systems (e.g., for hotels or conference rooms) but is tailored for an educational institute, with differentiated access for staff and students. The MVP will focus on core reservation capabilities to enable quick deployment and iterative improvements based on user feedback.

### 2.2 Product Functions
- **User Authentication**: Secure login, registration, and role assignment.
- **Availability Checking**: Real-time view of room schedules via calendar or list.
- **Staff Reservations**: Direct booking with date, time, duration, and purpose selection.
- **Student Applications**: Submission of requests with justification, proposed time, and duration; subject to admin/staff approval.
- **Approval Workflow**: Notifications and actions for approving/rejecting student requests.
- **Dashboard Views**: Personalized views showing upcoming reservations, history, and building-wide availability.
- **Notifications**: Email or in-app alerts for confirmations, changes, or reminders.
- **Cancellation and Editing**: Users can modify or cancel their reservations within defined rules.

### 2.3 User Classes and Characteristics
- **Administrators**: Enactus Technical Team members manage system configurations, rooms, and approvals; expected 5-10 users.
- **Staff Members**: ITI staff members and employees with moderate tech proficiency; primary users for direct reservations; expected 2-5 users.
- **Students**: Enrolled learners in certain programs, student activities; varying tech skills; submit applications; expected 100+ users.
All users are assumed to have basic web browsing experience and access to devices like computers or mobiles.

### 2.4 Operating Environment
- **Hardware**: Standard web servers (e.g., cloud-hosted like AWS or Azure) with database storage.
- **Software**: Web browser (Chrome, Firefox, Safari – latest versions); backend in a framework like Node.js or Django; database like PostgreSQL or MongoDB.
- **Network**: Internet access required; secure HTTPS connections.
The system should be responsive for desktop and mobile devices.

### 2.5 Design and Implementation Constraints
- Use open-source technologies where possible to minimize costs.
- Adhere to web accessibility standards (WCAG 2.1) for inclusive UX. (Level AA compliance minimum)
- Implement RESTful APIs for potential future integrations.
- Language: English (with potential for localization - Arabic).
- Development: Agile methodology for MVP iterations.

Assumptions: All users are either registered staff members, or students enrolled in any student activity (e.g. PSED, Enactus, ICPC, etc.); building has stable Wi-Fi; room details will be provided upfront.

## 3. Specific Requirements

### 3.1 External Interface Requirements

#### 3.1.1 User Interfaces
- Intuitive dashboard with navigation menu, calendar widget, etc.
- Forms for reservations/applications with validation (e.g., date pickers, text fields for purpose).
- Responsive design using frameworks like Bootstrap for mobile compatibility.
- Error messages and success notifications in plain language.

#### 3.1.2 Hardware Interfaces
None directly; assumes standard user devices.

#### 3.1.3 Software Interfaces
- Database interface for storing user data, rooms, and reservations.
- Email service API (e.g., SendGrid) for notifications.

#### 3.1.4 Communications Interfaces
- HTTPS for all data transmission.
- WebSockets for real-time updates (e.g., availability changes).

### 3.2 Functional Requirements
Functional requirements are grouped by module.

#### 3.2.1 User Management Module
- FR1.1: System shall allow new users to register with their activity ID and role selection (staff/student).
- FR1.2: System shall authenticate users via email/password or OAuth (e.g., ITI SSO).
- FR1.3: Admin shall assign/revoke roles and view user lists.

#### 3.2.2 Room Management Module
- FR2.1: Admin shall add rooms with attributes: floor (1 or 2), type (session, interview, workshop), capacity, amenities (e.g., projector, whiteboard).
- FR2.2: System shall display rooms in a searchable list or floor plan view.
- FR2.3: Admin shall edit or deactivate rooms.

#### 3.2.3 Reservation Module
- FR3.1: Users shall view room availability via calendar (daily/weekly views) with filters by floor, type.
- FR3.2: Staff shall create reservations by selecting room, date, start/end time, purpose; system checks for conflicts.
- FR3.3: Students shall submit applications with room preference, date/time, duration, and text justification.
- FR3.4: System shall prevent overlapping reservations and enforce minimum/maximum duration (e.g., 30 min to 4 hours).
- FR3.5: Users shall view, edit, or cancel their own reservations up to 24 hours in advance.

#### 3.2.4 Approval Workflow Module
- FR4.1: Admin/staff shall receive notifications for student applications.
- FR4.2: Approvers shall review, approve, or reject applications with comments.
- FR4.3: System shall notify applicants of decisions.

#### 3.2.5 Reporting and Notifications Module
- FR5.1: System shall generate basic reports (e.g., usage by room, daily schedule).
- FR5.2: Send email reminders 1 hour before reservations.
- FR5.3: In-app notifications for real-time updates.

### 3.3 Performance Requirements
- Response time: < 2 seconds for page loads and searches.
- Scalability: Handle up to 1,000 concurrent users.
- Uptime: 99% availability.
- Data handling: Support up to 50 rooms and 200 reservations per day.

### 3.4 Design Constraints
- Follow MVC architecture for maintainability.
- Use modular design for easy enhancements (e.g., adding floor plans).
- Ensure cross-browser compatibility.

### 3.5 Software System Attributes

#### 3.5.1 Reliability
- System shall recover from failures without data loss (e.g., backups every 24 hours).
- Error rate < 1% for transactions.

#### 3.5.2 Availability
- Accessible 24/7, with scheduled maintenance windows announced in advance.

#### 3.5.3 Security
- Encrypt sensitive data (e.g., passwords hashed).
- Role-based access control (RBAC).
- Protect against common vulnerabilities (SQL injection, XSS).
- Audit logs for all actions.

#### 3.5.4 Maintainability
- Code shall be well-documented with comments.
- Modular structure for easy updates.

#### 3.5.5 Portability
- Cloud-agnostic design for deployment on various hosts.

### 3.6 Other Requirements
- Internationalization: Support for date/time formats.
- Legal: Comply with data privacy laws (e.g., GDPR if applicable).

## Appendix A: Data Models
- **User Table**: ID, Email, Role, Name.
- **Room Table**: ID, Floor, Type, Capacity, Amenities.
- **Reservation Table**: ID, User_ID, Room_ID, Start_Time, End_Time, Purpose, Status (Pending/Approved/Cancelled), Justification (for students).

## Appendix B: Use Case Diagrams
(Describe or sketch: e.g., Use Case for Staff Reservation: Actor - Staff; Preconditions - Logged in; Steps - Select room, check availability, submit.)

This SRS provides a solid foundation for the MVP. Next steps include stakeholder review, prioritization of features, and prototyping for UX validation. If needed, we can iterate on loose ends like additional room types or integration ideas.