import React from 'react';
import { useQuery } from '@apollo/client';
import styled from '@emotion/styled';

// Import types
import type { TaskHistoryEntry, TaskFieldChange } from '../../api/types';
import { formatFieldChange, formatDateForDisplay } from '../../utils/taskHistory';

// Import styles
import './TaskHistory.css';

/**
 * Individual Task History Card Component - State 01-02 (Overview & Drill-down).
 * Renders a single history entry with 10px radius, 12px padding, 1px solid #E5E5E5 border.
 */

interface TaskHistoryCardProps {
  entry: TaskHistoryEntry;
}

const TaskHistoryCard: React.FC<TaskHistoryCardProps> = ({ entry }) => {
  const { actor, createdAt, changes } = entry;

  // Handle state where no actor (initial task creation)
  const isInitialCreation = !actor && changes.length === 1 && changes[0]?.field === 'TASK_ID';

  return (
    <HistoryCard>
      {/* State 13 - Actor + time formatting */}
      <HistoryCardHeader>
        {actor ? (
          <>
            <ActorAvatar>{actor.email.charAt(0).toUpperCase()}</ActorAvatar>
            <ActorTimeContainer>
              <ActorName>{actor.name}</ActorName>
              <ActorTime>{formatDateForDisplay(createdAt)}</ActorTime>
            </ActorTimeContainer>
          </>
        ) : (
          <EmptyActor>Initial task creation</EmptyActor>
        )}
      </HistoryCardHeader>

      {/* State 01 - Changes display */}
      <ChangeList>
        {changes.map((change: TaskFieldChange) => (
          <ChangeRow key={change.field}>
            <ChangeFieldName>{change.field}</ChangeFieldName>
            <ChangeDescription>
              {formatFieldChange(change.field, change.oldValue, change.newValue)}
            </ChangeDescription>
            
            {/* State 06/07 - Long description expansion */}
            {change.field === 'DESCRIPTION' && (change.oldValue || change.newValue).length > 200 && (
              <DescriptionExpandWrapper>
                {(change.oldValue || change.newValue)!.substring(0, 200)}
                <ViewFullChangeButton aria-label="View full description">
                  View full change
                </ViewFullChangeButton>
              </DescriptionExpandWrapper>
            )}
          </ChangeRow>
        ))}
      </ChangeList>

      {/* State 16 - Footer */}
    </HistoryCard>
  );
};

/**
 * Styled components for Task History Card
 */
const HistoryCard = styled.div`
  max-width: 680px;
  margin: 8px auto;
  padding: 12px 16px;
  background-color: #0A0A0A;
  border-radius: 16px;
  border: 1px solid #EDEDED;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);

  /* State 03 - Zero work handling */
  min-height: 60px;
`;

const HistoryCardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
`;

const ActorAvatar = styled.div`
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background-color: #E5E5E5;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: 'Geist', sans-serif;
  font-size: 12px;
  color: #636363;
`;

const ActorName = styled.span`
  font-family: 'Geist', sans-serif;
  color: #FFFFFF;
  font-size: 13px;
`;

const ActorTime = styled.span`
  font-family: 'Geist', sans-serif;
  color: #636363;
  font-size: 12px;
`;

const EmptyActor = styled.span`
  font-family: 'Geist', sans-serif;
  color: #636363;
  font-size: 13px;
  background-color: rgba(193, 0, 7, 0.1);
  padding: 4px 8px;
  border-radius: 4px;
`;

const ChangeList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

const ChangeRow = styled.div`
  padding: 6px;
  background-color: #171717;
  border-radius: 6px;
`;

const ChangeFieldName = styled.span`
  font-family: 'Geist', sans-serif;
  color: #E5E5E5;
  font-size: 12px;
  font-weight: 500;
`;

const ChangeDescription = styled.span`
  font-family: 'Geist', sans-serif;
  color: #636363;
  font-size: 13px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
`;

const DescriptionExpandWrapper = styled.div`
  max-width: 100%;
`;

const ViewFullChangeButton = styled.button`
  font-family: 'Geist', sans-serif;
  color: #E5E5E5;
  background: none;
  border: 1px solid #EDEDED;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  cursor: pointer;
  
  &:hover {
    background-color: #171717;
    color: #FFFFFF;
    border-color: #636363;
  }
`;

export default TaskHistoryCard;
